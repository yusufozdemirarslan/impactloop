// Home's "Needs attention" rule (FR-13), in one place: Home's list (server/analysis/reports.ts) and the Interventions
// page's "Needs attention" tab both use it, so the same heading never counts by two rules (UX-13).
import type { ResultState } from './domain'

/** Why an intervention needs attention, in the order Home lists them. */
export const ATTENTION_KINDS = ['overdue', 'not-carried-out', 'completion-unknown', 'uncategorized'] as const
export type AttentionKind = (typeof ATTENTION_KINDS)[number]

/** What the rule reads of an intervention: the server's summaries and the page's rows both have these fields. */
export interface AttentionFacts {
  overdue: number
  checkInsOpen: boolean
  type: string
  categorized: boolean
  assessment: { state: ResultState }
}

/**
 * Why an intervention needs attention, in Home's order: overdue check-ins; otherwise not carried out; otherwise
 * completion unknown, but only while its check-ins are open, since a missing check-in can be recorded only then (FR-03).
 * Besides any of these, an "Other" entry that no HR business partner has categorized yet (FR-01). Empty when none applies.
 */
export function attentionReasons(iv: AttentionFacts): AttentionKind[] {
  const out: AttentionKind[] = []
  if (iv.overdue > 0) out.push('overdue')
  else if (iv.assessment.state === 'not-carried-out') out.push('not-carried-out')
  else if (iv.assessment.state === 'completion-unknown' && iv.checkInsOpen) out.push('completion-unknown')
  if (iv.type === 'Other' && !iv.categorized) out.push('uncategorized')
  return out
}

/**
 * Whether an intervention needs attention: one row on the Interventions tab, and one item on Home for each reason, so
 * an overdue entry that is also an uncategorized "Other" is two items there.
 */
export const needsAttention = (iv: AttentionFacts) => attentionReasons(iv).length > 0
