import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, EyeOff } from 'lucide-react'
import { useRole } from '../components/layout/RoleContext'
import { getLatestQuarter, getTeamResults, getTeams, getUnits, FUNCTIONS } from '../lib/api'
import { Container, Eyebrow, PageHeader, Select } from '../components/ui/primitives'
import { VerdictBadge } from '../components/ui/verdict'

export default function TeamsPage() {
  const { role } = useRole()
  const [unit, setUnit] = useState('all')
  const [fn, setFn] = useState('all')
  const q = getLatestQuarter()
  const teams = getTeams(role).filter((t) => (unit === 'all' || t.unitId === unit) && (fn === 'all' || t.function === fn))

  return (
    <Container>
      <PageHeader
        eyebrow="Team results"
        title="Teams at a glance"
        description={`Latest team-level results for ${q.label}, listed alphabetically. No rankings, strength labels, or percentiles: open a team for its full results view.`}
        actions={
          <div className="flex gap-4">
            {role === 'hrbp' && (
              <Select label="Unit" value={unit} onChange={setUnit} options={[{ value: 'all', label: 'All units' }, ...getUnits().map((u) => ({ value: u.id, label: u.name }))]} className="w-44" />
            )}
            <Select label="Function" value={fn} onChange={setFn} options={[{ value: 'all', label: 'All functions' }, ...FUNCTIONS.map((f) => ({ value: f, label: f }))]} className="w-56" />
          </div>
        }
      />
      <div className="grid grid-cols-3 gap-6 xl:grid-cols-4">
        {teams.map((t) => {
          const r = getTeamResults(t.id)
          const latest = r.interventions[r.interventions.length - 1]
          const turnover = r.outcomes.find((o) => o.outcome.id === 'turnover')!
          return (
            <Link
              key={t.id}
              to={`/teams/${t.id}`}
              className="group flex flex-col rounded-sm border border-line bg-canvas p-5 text-ink no-underline transition-shadow hover:no-underline hover:shadow-card"
            >
              <Eyebrow>
                {t.function} · {t.members} members
              </Eyebrow>
              <h2 className="mt-1 font-serif text-[24px]">{t.name}</h2>
              {r.suppressed ? (
                <div className="mt-4 flex flex-1 flex-col rounded-sm border border-dashed border-line-strong bg-surface-raised p-4">
                  <EyeOff className="h-5 w-5 text-muted" aria-hidden />
                  <p className="mt-2 text-[13px] font-semibold text-ink">Below the privacy minimum</p>
                  <p className="mt-1 text-[12px] leading-snug text-ink-soft">Fewer than 4 members, so no results are shown or used in any total.</p>
                </div>
              ) : (
                <dl className="mt-4 grid flex-1 grid-cols-2 gap-x-4 gap-y-3">
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">Engagement score</dt>
                    <dd className="tabular mt-0.5 font-serif text-[24px] leading-none">{r.engagement !== null ? r.engagement.toFixed(2) : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">Turnover</dt>
                    <dd className="tabular mt-0.5 font-serif text-[24px] leading-none">{turnover.latest !== null ? `${turnover.latest.toFixed(1)}%` : '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">Response rate</dt>
                    <dd className="tabular mt-0.5 text-sm text-ink">{r.responseRate !== null ? `${Math.round(r.responseRate)}%` : 'Below minimum this quarter'}</dd>
                  </div>
                  <div>
                    <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">Q00 (Dec)</dt>
                    <dd className="tabular mt-0.5 text-sm text-ink">{r.q00 !== null ? r.q00.toFixed(2) : '—'}</dd>
                  </div>
                </dl>
              )}
              <div className="mt-4 border-t border-line pt-3">
                {latest && (
                  <>
                    <p className="text-[12px] text-muted">{latest.typeLabel}</p>
                    <div className="mt-1">
                      <VerdictBadge a={latest.a} size="sm" />
                    </div>
                  </>
                )}
                <span className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-brand-strong">
                  Team results <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </div>
            </Link>
          )
        })}
      </div>
    </Container>
  )
}
