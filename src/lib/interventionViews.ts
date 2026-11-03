// The Interventions page's tabs (src/pages/InterventionsPage.tsx): which of them list an intervention. Every intervention
// is in some tab besides All (K13), so each tab's empty text stays true.
import { needsAttention, type AttentionFacts } from '../../shared/attention'
import type { ResultState } from '../../shared/domain'
import type { InterventionView } from '../../shared/metrics'

/** What the tabs read of an intervention: the server's summaries and the page's rows both have these fields. */
export interface ViewFacts extends AttentionFacts {
  status: string
  assessment: { state: ResultState; paused?: boolean }
}

/** No verdict yet, and nothing for the team to do about it now. */
const WAITING: ResultState[] = ['descriptive', 'not-reportable', 'unreliable']

export function inView(iv: ViewFacts, v: InterventionView) {
  const a = iv.assessment
  if (v === 'verdicts') return a.state === 'verdict' && !a.paused
  // While reviewers pause verdicts, results show without a label, so they count as waiting. So does an intervention whose
  // completion is unknown once its check-ins have closed: the missing check-in can no longer be recorded, so it no longer
  // needs attention (FR-03), and it still has no verdict.
  if (v === 'waiting') return WAITING.includes(a.state) || (a.state === 'verdict' && !!a.paused) || (a.state === 'completion-unknown' && !needsAttention(iv))
  // Home's rule, so this tab lists the interventions Home's "Needs attention" names (UX-13).
  if (v === 'attention') return needsAttention(iv)
  if (v === 'ended') return iv.status !== 'Active'
  return true
}
