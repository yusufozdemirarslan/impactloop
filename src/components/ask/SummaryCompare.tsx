import { useId } from 'react'
import type { SummariesDto, SummaryDto } from '../../types'
import { useApi } from '../../lib/api'
import { formatDate } from '../../lib/format'
import { COMPARE_TEXT, COUNT_LABEL, previousApproved, WORDING_PARTS } from '../../../shared/summaries'
import { KeyValue } from '../ui/primitives'
import { ErrorState, LoadingState } from '../ui/states'

// G4: a draft leadership summary beside the last approved one for exactly the same units, each figure and part as that
// summary gives it, with no difference worked out (D179). Read live from the Summary page's own list, so it shows what that
// page shows, and nothing while reviewers pause verdicts (the list is empty then).

function Side({ s }: { s: SummaryDto }) {
  const id = useId()
  return (
    <div role="group" aria-labelledby={id} className="min-w-0">
      <p id={id} className="text-sm font-semibold text-ink">
        {s.quarterLabel} · {s.status === 'Approved' ? `Approved ${s.approvedAt ? formatDate(s.approvedAt.slice(0, 10)) : ''}`.trim() : 'Draft'}
      </p>
      <ul className="mt-1 text-sm text-ink-soft">
        <li>{s.facts.teamsCovered} teams</li>
        {s.facts.verdictCounts.map((v) => (
          <li key={v.label}>
            <span className="tabular">{v.teams ?? 'Fewer than 4'}</span> {COUNT_LABEL[v.label]}
          </li>
        ))}
      </ul>
      <dl className="mt-2 space-y-2">
        {(Object.keys(WORDING_PARTS) as (keyof typeof WORDING_PARTS)[]).map((k) => (
          <KeyValue key={k} label={WORDING_PARTS[k]}>
            <span className="text-pretty">{s.wording[k]}</span>
          </KeyValue>
        ))}
      </dl>
    </div>
  )
}

export function SummaryCompare({ id }: { id: number }) {
  const heading = useId()
  // Live, so a wording saved or undone from the card shows here at once.
  const list = useApi<SummariesDto>('/summaries', { recall: false, live: true })
  if (list.error) return <ErrorState error={list.error} onRetry={list.reload} className="mt-3" />
  if (!list.data) return <LoadingState label="Loading the summaries" className="py-4" />
  const draft = list.data.summaries.find((x) => x.id === id)
  if (!draft) return null
  const before = previousApproved(draft, list.data.summaries)
  return (
    <div role="group" aria-labelledby={heading} className="mt-3 border-t border-line pt-3">
      <p id={heading} className="text-xs font-semibold text-muted">
        {COMPARE_TEXT.heading}
      </p>
      {before ? (
        <div className="mt-2 grid grid-cols-1 gap-4 @min-[40rem]/ask:grid-cols-2">
          <Side s={draft} />
          <Side s={before} />
        </div>
      ) : (
        <p className="mt-1 max-w-xl text-pretty text-sm text-ink-soft">{COMPARE_TEXT.none}</p>
      )}
    </div>
  )
}
