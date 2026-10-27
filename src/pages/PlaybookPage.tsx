import { useState } from 'react'
import { EyeOff } from 'lucide-react'
import { getMenu, getOutcomes, getPlaybook, getRankedPlaybook, measureName, FUNCTIONS, VERDICT_LABELS } from '../lib/api'
import { Card, CardHeader, Container, Eyebrow, PageHeader, Select, Tabs } from '../components/ui/primitives'
import { VERDICT_COLORS, VerdictBars, VerdictKey } from '../components/charts/charts'
import type { FunctionName, OutcomeId } from '../types'

export default function PlaybookPage() {
  const [fn, setFn] = useState<FunctionName>('Customer service')
  const [outcome, setOutcome] = useState<OutcomeId | 'all'>('all')
  const { shown, hidden } = getRankedPlaybook(fn, outcome)
  const cells = getPlaybook(outcome)
  const menu = getMenu()
  const bars = shown.map((c) => ({ name: c.type, ...c.counts }))

  return (
    <Container>
      <PageHeader
        eyebrow="Playbook · organization-wide"
        title="What has worked for similar teams"
        description="Past interventions and their verdicts across the organization, by type and function, unsuccessful ones included. These are results that followed each intervention, not proof that it works."
        actions={
          <Select
            label="Intended outcome"
            value={outcome}
            onChange={(v) => setOutcome(v as OutcomeId | 'all')}
            options={[{ value: 'all', label: 'All intended outcomes' }, ...getOutcomes().map((o) => ({ value: o.id, label: o.intendedOutcome }))]}
            className="w-64"
          />
        }
      />
      <Tabs label="Function" value={fn} onChange={setFn} options={FUNCTIONS.map((f) => ({ value: f, label: f }))} />

      <div className="mt-8 grid grid-cols-[minmax(0,1fr)_420px] gap-8">
        <Card>
          <CardHeader eyebrow={`Ranked by share of meaningful improvement · ${fn}`} title="Intervention types" />
          {shown.length ? (
            <ol className="divide-y divide-line">
              {shown.map((c, i) => {
                const m = menu.find((x) => x.type === c.type)!
                const total = VERDICT_LABELS.reduce((n, l) => n + c.counts[l], 0)
                return (
                  <li key={c.type} className="grid grid-cols-[56px_1fr] gap-4 px-6 py-5">
                    <span className="font-serif text-[36px] font-light leading-none text-brand-strong">{String(i + 1).padStart(2, '0')}</span>
                    <div>
                      <Eyebrow>
                        {m.focusItem} · {measureName(m.outcome)}
                      </Eyebrow>
                      <h3 className="mt-1 font-serif text-[22px] leading-tight">{c.type}</h3>
                      <p className="mt-1 text-sm text-ink-soft">
                        <strong className="font-semibold text-ink">
                          {c.counts['Meaningful improvement']} of {total}
                        </strong>{' '}
                        verdicts showed a meaningful improvement · {c.teams} teams · {c.tier3} at Tier 3, {c.tier2} at Tier 2
                        {c.overlaps ? ` · ${c.overlaps} with overlapping interventions` : ''}
                      </p>
                      <div className="mt-3 flex h-2.5 overflow-hidden rounded-[1px]" role="img" aria-label={VERDICT_LABELS.map((l) => `${l}: ${c.counts[l]}`).join(', ')}>
                        {VERDICT_LABELS.map((l) =>
                          c.counts[l] ? <span key={l} style={{ width: `${(c.counts[l] / total) * 100}%`, background: VERDICT_COLORS[l] }} className="border-r border-canvas last:border-0" /> : null,
                        )}
                      </div>
                      <p className="mt-1.5 text-[12px] text-muted">
                        {VERDICT_LABELS.filter((l) => c.counts[l]).map((l) => `${c.counts[l]} ${l.toLowerCase()}`).join(' · ')}
                      </p>
                    </div>
                  </li>
                )
              })}
            </ol>
          ) : (
            <p className="px-6 py-8 text-sm text-ink-soft">No intervention type aimed at this outcome has verdicts from at least 4 teams in this function yet. Try another function or outcome.</p>
          )}
          {hidden.length > 0 && (
            <div className="border-t border-line bg-surface-raised px-6 py-4">
              <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
                <EyeOff className="h-4 w-4 text-muted" aria-hidden /> Too few teams
              </p>
              <p className="mt-1 text-[13px] text-ink-soft">
                {hidden.map((c) => c.type).join(', ')}: verdicts from fewer than 4 teams. Counts are hidden, and no total reveals them by subtraction.
              </p>
            </div>
          )}
        </Card>

        <div className="space-y-8">
          <Card className="p-6">
            <p className="mb-3 text-sm font-semibold text-ink">Verdict counts by type · {fn}</p>
            {bars.length ? <VerdictBars data={bars} height={Math.max(120, bars.length * 44)} /> : <p className="text-sm text-ink-soft">No cells with at least 4 teams.</p>}
          </Card>
          <Card>
            <CardHeader eyebrow="All cells" title="By type and function" />
            <table className="w-full text-left text-[13px]">
              <thead className="border-b border-line text-[11px] uppercase tracking-[0.06em] text-muted">
                <tr>
                  <th className="px-6 py-2 font-semibold">Type</th>
                  <th className="px-2 py-2 font-semibold">Service</th>
                  <th className="px-6 py-2 font-semibold">Disputes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {menu.map((m) => (
                  <tr key={m.type}>
                    <td className="px-6 py-2.5 font-semibold text-ink">{m.type}</td>
                    {FUNCTIONS.map((f) => {
                      const c = cells.find((x) => x.type === m.type && x.function === f)!
                      return (
                        <td key={f} className="tabular px-2 py-2.5 text-ink-soft last:px-6">
                          {c.suppressed ? <span className="text-muted">Too few teams</span> : `${c.counts['Meaningful improvement']} of ${c.teams} improved`}
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="border-t border-line px-6 py-3">
              <VerdictKey labels={VERDICT_LABELS} />
              <p className="mt-2 text-[12px] text-muted">
                Cells need verdicts from at least 4 teams. &ldquo;Other&rdquo; entries join only after an HR business partner categorizes them. Interventions logged during use are not included.
              </p>
            </div>
          </Card>
        </div>
      </div>
    </Container>
  )
}
