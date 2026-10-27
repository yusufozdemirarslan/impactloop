import { useState } from 'react'
import { EyeOff } from 'lucide-react'
import { VERDICT_LABELS, measureName, type FunctionName, type PlaybookCell, type PlaybookDto, type VerdictLabel } from '../types'
import { useApi } from '../lib/api'
import { useAuth } from '../components/layout/AuthContext'
import { Button, Card, CardHeader, Container, PageHeader, Select, cx } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { VerdictBars } from '../components/charts/charts'

const SHORT_FUNCTION: Record<FunctionName, string> = { 'Customer service': 'Service', 'Card disputes and fraud': 'Disputes' }

// Same theme tokens as the chart's verdict colors.
const SWATCH: Record<VerdictLabel, string> = {
  'Meaningful improvement': 'bg-chart-improve',
  'No meaningful change': 'bg-chart-neutral',
  'Mixed result': 'bg-chart-mixed',
  Decline: 'bg-chart-decline',
}

/** FR-11: verdicts by intervention type and function, filterable by intended outcome. Never ranked or totaled across cells. */
export default function PlaybookPage() {
  const { meta } = useAuth()
  const [outcome, setOutcome] = useState('all')
  return (
    <>
      <Container>
        <PageHeader
          eyebrow="Playbook · organization-wide"
          title="What has worked for similar teams"
          description="Verdicts that followed each intervention type across the organization, unsuccessful ones included. They show what coincided with each type, not what it will do for your team."
          actions={
            <Select
              label="Intended outcome"
              value={outcome}
              onChange={setOutcome}
              options={[{ value: 'all', label: 'All intended outcomes' }, ...meta.outcomes.map((o) => ({ value: o.id, label: o.intendedOutcome }))]}
              className="w-64"
            />
          }
        />
      </Container>
      {/* Keyed by outcome so a slower, older response can never replace the newer one. */}
      <PlaybookResults key={outcome} outcome={outcome} onShowAll={() => setOutcome('all')} />
    </>
  )
}

function PlaybookResults({ outcome, onShowAll }: { outcome: string; onShowAll: () => void }) {
  const state = useApi<PlaybookDto>(`/playbook?outcome=${encodeURIComponent(outcome)}`)
  return (
    <Loadable state={state} label="Loading the playbook">
      {(p) => (
        <Container className="pb-16">
          <Playbook p={p} onShowAll={onShowAll} />
        </Container>
      )}
    </Loadable>
  )
}

function Playbook({ p, onShowAll }: { p: PlaybookDto; onShowAll: () => void }) {
  const { meta } = useAuth()
  const filtered = p.outcome !== 'all'
  const outcomeLabel = meta.outcomes.find((o) => o.id === p.outcome)?.intendedOutcome ?? p.outcome
  if (!p.cells.length)
    return <EmptyState title="No playbook results yet" text="Results appear once intervention types have verdicts. Log interventions and record check-ins so verdicts can follow." />

  // Types and functions keep the server's fixed menu order: nothing here is ranked.
  const types = [...new Set(p.cells.map((c) => c.type))]
  const functions = [...new Set(p.cells.map((c) => c.function))]
  const cellOf = (type: string, fn: string) => p.cells.find((c) => c.type === type && c.function === fn)
  const reasonOf = (c: PlaybookCell) => p.withdrawals.find((w) => w.type === c.type && w.function === c.function)?.reason
  // One bar per shown cell; counts are never added across cells, so hidden cells stay hidden.
  const bars = functions.flatMap((fn) => p.cells.filter((c) => c.function === fn && !c.suppressed)).map((c) => ({ name: `${c.type} (${SHORT_FUNCTION[c.function] ?? c.function})`, ...c.counts }))

  return (
    <div className="grid grid-cols-1 gap-8 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start">
      <Card>
        <CardHeader eyebrow={filtered ? `Intended outcome: ${outcomeLabel}` : undefined} title="Results by type and function" />
        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-sm">
            <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
              <tr>
                <th scope="col" className="px-6 py-2.5 font-semibold">
                  Intervention type
                </th>
                {functions.map((fn) => (
                  <th key={fn} scope="col" className="px-4 py-2.5 font-semibold last:pr-6">
                    {fn}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {types.map((type) => {
                const m = meta.menu.find((x) => x.type === type)
                return (
                  <tr key={type} className="align-top">
                    <th scope="row" className="px-6 py-4 text-left font-normal">
                      <span className="block font-serif text-[18px] leading-tight text-ink">{type}</span>
                      {m && (
                        <span className="mt-1 block text-[12px] text-muted">
                          {m.focusItem} · {measureName(m.outcome)}
                        </span>
                      )}
                    </th>
                    {functions.map((fn) => {
                      const c = cellOf(type, fn)
                      return (
                        <td key={fn} className="px-4 py-4 last:pr-6">
                          {c ? <CellResult c={c} reason={reasonOf(c)} /> : <span className="text-muted">—</span>}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="border-t border-line px-6 py-3 text-[12px] leading-relaxed text-muted">
          A cell needs verdicts from at least 4 teams; smaller cells show &ldquo;Too few teams&rdquo;, and no total reveals them. &ldquo;Other&rdquo; entries join once an HR business partner
          categorizes them. Interventions logged during use are not included.
        </p>
      </Card>

      <Card className="p-6">
        <p className="text-sm font-semibold text-ink">Verdict counts by type</p>
        <p className="mt-0.5 text-[12px] text-muted">One bar per shown cell; counts are never added across cells.</p>
        <div className="mt-4">
          {bars.length ? (
            <VerdictBars data={bars} height={Math.max(140, bars.length * 44)} />
          ) : (
            <EmptyState
              title="No cell has enough teams yet"
              text={
                filtered
                  ? `No intervention type aimed at ${outcomeLabel.toLowerCase()} has verdicts from at least 4 teams in one function yet.`
                  : 'No intervention type has verdicts from at least 4 teams in one function yet. Cells fill in as quarters arrive.'
              }
              action={
                filtered ? (
                  <Button variant="secondary" size="sm" onClick={onShowAll}>
                    Show all intended outcomes
                  </Button>
                ) : undefined
              }
            />
          )}
        </div>
      </Card>
    </div>
  )
}

function CellResult({ c, reason }: { c: PlaybookCell; reason?: string }) {
  if (c.suppressed)
    return (
      <div className="text-[13px] text-muted">
        <p className="flex items-center gap-1.5">
          <EyeOff className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {c.withdrawn ? 'Withdrawn by reviewers' : 'Too few teams'}
        </p>
        {c.withdrawn && reason && <p className="mt-1 text-[12px]">{reason}</p>}
      </div>
    )
  const verdicts = VERDICT_LABELS.reduce((n, l) => n + c.counts[l], 0)
  return (
    <div>
      <p className="text-[13px] text-ink-soft">
        <span className="tabular font-semibold text-ink">{verdicts}</span> verdict{verdicts === 1 ? '' : 's'} from <span className="tabular font-semibold text-ink">{c.teams}</span> teams
      </p>
      <ul className="mt-2 space-y-1">
        {VERDICT_LABELS.filter((l) => c.counts[l] > 0).map((l) => (
          <li key={l} className="flex items-center gap-2 text-[13px] text-ink">
            <span className={cx('h-2.5 w-2.5 shrink-0 rounded-[1px]', SWATCH[l])} aria-hidden />
            <span className="tabular font-semibold">{c.counts[l]}</span>
            {l}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12px] text-muted">
        {c.tier3} at Tier 3, {c.tier2} at Tier 2{c.overlaps ? ` · ${c.overlaps} with overlapping interventions` : ''}
      </p>
    </div>
  )
}
