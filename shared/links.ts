// The links Loopy offers under a result's next step (A2, F9): built by code from the rules' own fields (state, label,
// confidence and whether expansion qualifies, read after the reviewer modes), never from the model or the next-step text.
// Links save nothing; a stop keeps its own Confirm stop. No Correct link (FR-03, section 11), and never a team or an
// intervention to try (FR-04, FR-06, D48): the expansion link names the entry's own plan and no team.
import type { LogFormState } from './api'
import { measureName, type FunctionName, type Role, type VerdictLabel } from './domain'

export interface NextStepLink {
  /**
   * 'checkins': a manager's card shows A1's live rows for the entry instead of the link (Q15b). 'discussion': the
   * briefing's link to the entry's page, where FR-14's paragraphs are (C2); an answer's card shows them in place.
   */
  kind: 'log' | 'checkins' | 'playbook' | 'stop' | 'discussion'
  text: string
  to: string
  /** The Log form's router state: an "Other" entry's name, kept out of the address (UX-23). */
  state?: LogFormState
}

/** The result as shown, after reviewer modes: a mode leaves a verdict with no label and no expansion, so no verdict-based link shows. */
export interface NextStepResult {
  state: string
  label?: VerdictLabel
  confidence?: string
  expansionQualifies: boolean
}

export interface NextStepEntry {
  id: string
  type: string
  otherName: string | null
  focusItem: string
  outcome: string
  teamFunction: FunctionName
  /** Active with check-ins open, read live: a stop and a check-in need both. */
  open: boolean
}

export interface NextStepViewer {
  role: Role
  /** The role may open the Log form and the entry's option is active (or Other). */
  canLog: boolean
  /** Teams in the role's scope: the expansion link needs another team to log for. */
  teams: number
}

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** Each result's next step, with its one action where Section 7's step has one, in the order the step names them. */
export function nextStepLinks(a: NextStepResult, e: NextStepEntry, v: NextStepViewer): NextStepLink[] {
  const checkIns: NextStepLink = { kind: 'checkins', text: 'Record check-ins', to: `/check-ins?intervention=${e.id}` }
  if (a.state === 'completion-unknown' || a.state === 'not-carried-out') return e.open ? [checkIns] : []
  if (a.state !== 'verdict') return []
  if (a.expansionQualifies) {
    if (!v.canLog || v.teams < 2) return []
    const q = new URLSearchParams({ type: e.type, focus: e.focusItem, outcome: e.outcome })
    return [{ kind: 'log', text: v.teams === 2 ? 'Log the same intervention for another team' : 'Log the same intervention for more teams', to: `/log?${q}`, ...(e.otherName ? { state: { name: e.otherName } } : {}) }]
  }
  const playbook: NextStepLink = { kind: 'playbook', text: `See playbook alternatives (${e.teamFunction}, ${lower(measureName(e.outcome))})`, to: `/playbook?${new URLSearchParams({ fn: e.teamFunction, outcome: e.outcome })}` }
  // The engine's order (Section 7): a mixed result is adjusted whatever the confidence; an improvement, or Low confidence, continues.
  if (a.label === 'Mixed result') return [playbook]
  if ((a.label !== 'No meaningful change' && a.label !== 'Decline') || a.confidence === 'Low') return []
  // On the two discontinue steps, stopping is the team's choice through its manager (A2: no Stop link for HR business partners).
  return v.role === 'manager' && e.open ? [playbook, { kind: 'stop', text: 'Open the Stop panel', to: `/interventions/${e.id}?panel=stop` }] : [playbook]
}
