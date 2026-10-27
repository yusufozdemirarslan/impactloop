import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ArrowDownRight, ArrowUpRight, ChevronRight, Minus } from 'lucide-react'
import { useRole } from '../components/layout/RoleContext'
import { getGallupNotice, getItemWording, getTeamResults, getTeamTrend, getQuarters, companyAverage, type InterventionRow } from '../lib/api'
import { formatShortDate } from '../lib/dates'
import { Card, CardHeader, Container, Eyebrow, SuppressedPanel, Tabs, TextLink } from '../components/ui/primitives'
import { TierBadge, VerdictBadge, DiscussionQuestions } from '../components/ui/verdict'
import { LineKey, TrendChart } from '../components/charts/charts'
import type { MeasureId } from '../types'
import NotFoundPage from './NotFoundPage'

const LEVELS = ['Basic needs', 'Individual', 'Teamwork', 'Growth'] as const

export default function TeamResultsPage() {
  const { id } = useParams()
  const { user } = useRole()
  const [trend, setTrend] = useState<MeasureId>('engagement')
  if (!id || !user.teamIds.includes(id)) return <NotFoundPage />
  const r = getTeamResults(id)
  const t = r.team
  const quarters = getQuarters()
  const trendData = getTeamTrend(id, trend).map((p, i) => ({ ...p, company: companyAverage(trend, i) }))
  const trendMeta: Record<string, { decimals: number; suffix: string; label: string }> = {
    engagement: { decimals: 2, suffix: '', label: 'Engagement score' },
    Q00: { decimals: 2, suffix: '', label: 'Q00 Overall satisfaction (December only)' },
    turnover: { decimals: 1, suffix: '%', label: 'Voluntary turnover' },
    absenteeism: { decimals: 1, suffix: '%', label: 'Absenteeism' },
    productivity: { decimals: 1, suffix: '', label: 'Productivity' },
    csat: { decimals: 1, suffix: '', label: 'Customer satisfaction' },
    response: { decimals: 0, suffix: '%', label: 'Response rate' },
  }
  const focus = r.interventions[r.interventions.length - 1]?.iv.focusItem

  return (
    <Container>
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 pt-8 text-[13px] text-muted">
        <Link to="/teams">Team results</Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        <span>{t.name}</span>
      </nav>
      <header className="pb-8 pt-4">
        <Eyebrow tone="brand">
          Team results view · {t.function} · {t.members} members
        </Eyebrow>
        <h1 className="mt-2 font-serif text-[40px] font-normal leading-[1.1]">{t.name}</h1>
        <p className="mt-3 max-w-3xl text-[16px] text-ink-soft">
          {r.latestQuarter.label} {r.latestQuarter.surveyKind.toLowerCase()}. Support for the State of the Team conversation: descriptive only, with no rankings, strength labels,
          percentiles, or recommendations.
        </p>
      </header>

      {r.suppressed ? (
        <div className="space-y-8">
          <SuppressedPanel teamName={t.name} />
          <InterventionList rows={r.interventions} />
        </div>
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)_380px] gap-8">
          <div className="space-y-8">
            <Card>
              <CardHeader
                eyebrow={`The 12 items by level · ${r.latestQuarter.label}`}
                title="Item averages"
                action={<span className="text-[12px] text-muted">● Foundation item (Q01 to Q06)</span>}
              />
              <table className="w-full text-left text-sm">
                <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
                  <tr>
                    <th className="px-6 py-2.5 font-semibold">Item</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Team average</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Since last quarter</th>
                    <th className="px-6 py-2.5 text-right font-semibold">Company average</th>
                  </tr>
                </thead>
                {LEVELS.map((level) => (
                  <tbody key={level} className="border-b border-line last:border-0">
                    <tr>
                      <th colSpan={4} className="bg-surface-raised px-6 py-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-soft">
                        {level}
                      </th>
                    </tr>
                    {r.items
                      .filter((i) => i.item.level === level)
                      .map((i) => (
                        <tr key={i.item.id} className="border-t border-line first:border-0">
                          <td className="px-6 py-2.5">
                            <span className="font-semibold text-ink">
                              {i.item.id} {i.item.name}
                            </span>
                            {i.item.foundation && <span className="ml-2 text-brand-strong" aria-label="Foundation item">●</span>}
                            {i.item.id === focus && <span className="ml-2 text-[12px] text-muted">Current focus item</span>}
                            {getItemWording(i.item.id) && <span className="block text-[12px] italic text-muted">&ldquo;{getItemWording(i.item.id)}&rdquo;</span>}
                          </td>
                          <td className="tabular px-3 py-2.5 text-right font-serif text-[17px]">{i.latest !== null ? i.latest.toFixed(2) : <span className="text-[12px] text-muted">Below minimum</span>}</td>
                          <td className="tabular px-3 py-2.5 text-right">
                            {i.change === null ? (
                              <span className="text-muted">—</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-ink-soft">
                                {i.change > 0.005 ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /> : i.change < -0.005 ? <ArrowDownRight className="h-3.5 w-3.5" aria-hidden /> : <Minus className="h-3.5 w-3.5" aria-hidden />}
                                {i.change >= 0.005 ? '+' : i.change <= -0.005 ? '−' : ''}
                                {Math.abs(i.change).toFixed(2)}
                              </span>
                            )}
                          </td>
                          <td className="tabular px-6 py-2.5 text-right text-ink-soft">{i.company?.toFixed(2)}</td>
                        </tr>
                      ))}
                  </tbody>
                ))}
              </table>
              <p className="border-t border-line px-6 py-3 text-[12px] text-muted">Item names abbreviate Gallup&rsquo;s Q12 items. {getGallupNotice()}</p>
            </Card>

            <Card>
              <CardHeader eyebrow="Trends by quarter" title={trendMeta[trend].label} action={<LineKey baseline={false} teamLabel={t.name} comparisonLabel="Company average" />} />
              <div className="px-6 pt-4">
                <Tabs
                  label="Trend measure"
                  value={trend}
                  onChange={setTrend}
                  options={[
                    { value: 'engagement', label: 'Engagement score' },
                    { value: 'Q00', label: 'Q00' },
                    { value: 'turnover', label: 'Turnover' },
                    { value: 'absenteeism', label: 'Absenteeism' },
                    { value: 'productivity', label: 'Productivity' },
                    { value: 'csat', label: 'Customer satisfaction' },
                    { value: 'response', label: 'Response rate' },
                  ]}
                />
              </div>
              <div className="px-6 py-5">
                <TrendChart
                  data={trend === 'Q00' ? trendData.filter((_, i) => quarters[i].season === 4) : trendData}
                  height={220}
                  decimals={trendMeta[trend].decimals}
                  suffix={trendMeta[trend].suffix}
                  label={`${t.name} ${trendMeta[trend].label} by quarter`}
                />
                <p className="mt-2 text-[12px] text-muted">
                  {trend === 'engagement' && 'The engagement score is ImpactLoop’s average of the 12 item averages, excluding Q00. '}
                  {trend === 'Q00' && 'Q00 is asked only in the December annual survey. '}
                  {trend === 'response' && 'Response rate is a data-quality signal only. '}
                  Gaps mark quarters below the privacy minimum.
                </p>
              </div>
            </Card>
          </div>
          <aside className="space-y-6">
            <Card className="p-6">
              <Eyebrow className="mb-4">Outcomes · {r.latestQuarter.label}</Eyebrow>
              <dl className="space-y-4">
                <div className="flex items-baseline justify-between border-b border-line pb-3">
                  <dt className="text-sm text-ink-soft">Engagement score</dt>
                  <dd className="tabular font-serif text-[22px]">
                    {r.engagement?.toFixed(2)} <span className="text-[12px] font-sans text-muted">company {r.engagementCompany?.toFixed(2)}</span>
                  </dd>
                </div>
                {r.outcomes.map((o) => (
                  <div key={o.outcome.id} className="flex items-baseline justify-between border-b border-line pb-3 last:border-0">
                    <dt className="text-sm text-ink-soft">{o.outcome.name}</dt>
                    <dd className="tabular font-serif text-[22px]">
                      {o.latest?.toFixed(1)}
                      {o.outcome.unit === 'pp' ? '%' : ''}{' '}
                      <span className="font-sans text-[12px] text-muted">
                        company {o.company?.toFixed(1)}
                        {o.outcome.unit === 'pp' ? '%' : ''}
                      </span>
                    </dd>
                  </div>
                ))}
              </dl>
            </Card>
            <InterventionList rows={r.interventions} />
            {focus && (
              <Card className="p-6">
                <Eyebrow className="mb-3">Discussion questions</Eyebrow>
                <DiscussionQuestions focus={focus} />
              </Card>
            )}
          </aside>
        </div>
      )}
    </Container>
  )
}

function InterventionList({ rows }: { rows: InterventionRow[] }) {
  return (
    <Card>
      <CardHeader eyebrow="Verdicts" title="Interventions on this team" action={<TextLink to="/log">Log</TextLink>} />
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.iv.id}>
            <Link to={`/interventions/${r.iv.id}`} className="block px-6 py-4 text-ink no-underline hover:bg-surface-raised hover:no-underline">
              <p className="text-sm font-semibold">{r.typeLabel}</p>
              <p className="text-[12px] text-muted">
                Started {formatShortDate(r.iv.startDate)} · {r.status}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <VerdictBadge a={r.a} size="sm" />
                <TierBadge a={r.a} />
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}
