// Links into Log intervention that carry context (R-12): a team from its results page, or an intervention from a
// verdict or the playbook. The form keeps only the values that are valid for the user; the server checks every
// field again on save.
import { OTHER_NAME_PATTERN } from '../../shared/domain'

/** ?team= a team id, ?type= an active menu option's name or Other, ?focus= Q01 to Q12, ?outcome= an intended outcome, ?name= an "Other" entry's short name. */
export interface LogContext {
  team?: string
  type?: string
  focus?: string
  outcome?: string
  name?: string | null
}

const KEYS = ['team', 'type', 'focus', 'outcome', 'name'] as const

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
  /** Active menu options. */
  menu: { type: string; focusItem: string; outcome: string }[]
  /** Focus items that can be logged (Q01 to Q12). */
  items: { id: string }[]
  outcomes: { id: string }[]
  /** HR business partners log several teams at once, managers one. */
  multi: boolean
}

/**
 * What the form starts with: each linked value that is valid for this user, else the usual default. A link may repeat
 * ?team= (a manager keeps the first in scope). Anything else is dropped without a message.
 */
export function logPrefill(params: URLSearchParams, o: Choices) {
  const linked = [...new Set(params.getAll('team'))].filter((id) => o.teams.some((t) => t.id === id))
  const option = o.menu.find((m) => m.type === params.get('type'))
  const type = option?.type ?? (params.get('type') === 'Other' ? 'Other' : '')
  // The server's rule for an "Other" name: trimmed, 2 to 60 characters, letters, numbers and simple punctuation.
  const name = (params.get('name') ?? '').trim()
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
