// The links Loopy offers under a result's next step (A2, F9): built by code from the rules' own fields (state, label,
// confidence and whether expansion qualifies, read after the reviewer modes), never from the model or the next-step text.
// Links save nothing; a stop keeps its own Confirm stop. No Correct link (FR-03, section 11), and never a team or an
// intervention to try (FR-04, FR-06, D48): the expansion link names the entry's own plan and no team.
import type { AnswerLink, LogFormState } from './api'
import { daysBetween, formatLongDate } from './dates'
import { FUNCTIONS, LOCK_DAYS, measureName, OUTCOME_IDS, type FunctionName, type Role, type VerdictLabel } from './domain'

/** P3: the Interventions page's own filters, so a count Loopy gives is the number the page lists. */
export interface ListFilters {
  unit?: string
  type?: string
  result?: string
  teamId?: string
}

/** One entry against the Interventions page's filters: a menu type also takes in the "Other" entries categorized as it (FR-01). */
export const listed = (iv: { unitName: string; type: string; playbookCategory: string | null; teamId: string; assessment: { label?: string } }, f: ListFilters) =>
  (!f.unit || iv.unitName === f.unit) && (!f.type || iv.type === f.type || iv.playbookCategory === f.type) && (!f.result || iv.assessment.label === f.result) && (!f.teamId || iv.teamId === f.teamId)

/** P3: Interventions filtered as an answer found its entries, `of` of them, its team said by `teamName`; a result filter only while no reviewer mode is on (FR-24). */
export function interventionsLink(f: ListFilters, modesOn: boolean, of: number, teamName = f.teamId): AnswerLink {
  const kept: ListFilters = { ...f, result: modesOn ? undefined : f.result }
  const q = new URLSearchParams(Object.entries(kept).filter((e): e is [string, string] => !!e[1]))
  const said = [kept.teamId && teamName, kept.type && `type: ${kept.type}`, kept.unit && `unit: ${kept.unit}`, kept.result && `result: ${kept.result}`].filter(Boolean)
  return { kind: 'interventions', text: `Open all on Interventions (${said.join(', ')})`, to: `/interventions?${q}`, of }
}

/** G6: one save's entries for several teams on Interventions (?batch=), with code's line: its intervention, logged date and entries in scope. */
export const rolloutLink = (batch: string, type: string, loggedDate: string, of: number): AnswerLink => ({
  kind: 'rollout',
  text: 'Open on Interventions',
  to: `/interventions?${new URLSearchParams({ batch })}`,
  of,
  line: `${type} · logged together on ${formatLongDate(loggedDate)} · ${of} entries in your scope`,
})

/**
 * One team's review addresses (P6, E1, E2): Team results with the discussion questions for its current focus item open
 * (#discussion), the printable review brief and the review meeting, both views of Interventions.
 */
export const reviewLinks = (teamId: string) => ({
  discussion: `/teams/${teamId}#discussion`,
  results: `/teams/${teamId}`,
  brief: `/interventions?team=${teamId}&view=review`,
  meeting: `/interventions?team=${teamId}&view=meeting`,
})

/** P3: Team results, on its weekly view for a weekly trend. */
export const teamResultsLink = (teamId: string, period: 'quarter' | 'week'): AnswerLink =>
  period === 'week' ? { kind: 'team', text: 'Open team results (weekly view)', to: `/teams/${teamId}?period=week` } : { kind: 'team', text: 'Open team results', to: `/teams/${teamId}` }

/** P3: the playbook on the function and outcome the answer read; a value the page does not offer is left out (D77). */
export function playbookLink(fn: unknown, outcome: unknown): AnswerLink {
  const q = new URLSearchParams([...(FUNCTIONS.includes(fn as FunctionName) ? [['fn', fn as string]] : []), ...((OUTCOME_IDS as readonly unknown[]).includes(outcome) ? [['outcome', outcome as string]] : [])])
  return { kind: 'playbook', text: 'Open the playbook', to: `${q}` ? `/playbook?${q}` : '/playbook' }
}

/** The entry page's own panels (InterventionDetailPage, P1): a stop while check-ins are open; a correction then, or within 14 days of logging. */
export const stoppable = (iv: { status: string; checkInsOpen: boolean }) => iv.status === 'Active' && iv.checkInsOpen
export const correctable = (iv: { status: string; checkInsOpen: boolean; loggedDate: string }, today: string) => iv.status === 'Active' && (iv.checkInsOpen || daysBetween(iv.loggedDate, today) <= LOCK_DAYS)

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
