import { useState, type ReactNode } from 'react'
import { CheckCircle2, Download, Lock, PenLine } from 'lucide-react'
import { CartesianGrid, Line, LineChart, ResponsiveContainer, XAxis, YAxis, Tooltip } from 'recharts'
import { useRole } from '../components/layout/RoleContext'
import { getLeadershipSummary, getOrg, getUser } from '../lib/api'
import { formatDate } from '../lib/dates'
import { formatChange } from '../lib/rules'
import { Button, Chip, Container, cx, Eyebrow } from '../components/ui/primitives'
import { VerdictBars } from '../components/charts/charts'
import { useDemoNotice } from '../components/ui/DemoNotice'
import type { VerdictLabel } from '../types'

export default function LeadershipSummaryPage() {
  const { role } = useRole()
  const notice = useDemoNotice()
  const s = getLeadershipSummary()
  const org = getOrg()
  const hrbp = getUser('hrbp')
  const isHrbp = role === 'hrbp'
  const [editing, setEditing] = useState(false)

  const qualifying = s.byType.filter((t) => t.qualifies)
  const tooFew = s.byType.filter((t) => !t.qualifies)
  const carried = s.completion.find((c) => c.label === 'Carried out')!.teams
  const otherCompletion = s.completion.filter((c) => c.label !== 'Carried out').reduce((n, c) => n + c.teams, 0)
  const onTime = s.followThrough.reduce((n, u) => n + u.onTime, 0) / s.followThrough.length
  const improve = s.shownVerdicts.find((v) => v.label === 'Meaningful improvement')
  const noChange = s.shownVerdicts.find((v) => v.label === 'No meaningful change')
  const expand = qualifying.filter((t) => t.recommendation === 'Consider expanding').map((t) => t.type.toLowerCase())
  const retire = qualifying.filter((t) => t.recommendation === 'Review or retire').map((t) => t.type.toLowerCase())

  const [intro, setIntro] = useState(
    `Teams across both units logged ${s.started} interventions by the end of ${s.quarter.label}, and most were carried out as planned. ` +
      `${expand.length ? `Results for ${expand.join(' and ')} are the most encouraging, ` : ''}while ${retire.length ? `${retire.join(' and ')} has not shown a meaningful improvement on any team with a verdict` : 'other types remain mixed'}.`,
  )
  const [closing, setClosing] = useState(
    'These results followed the interventions; they do not prove the interventions made the difference. Decisions stay with managers, teams, and HR business partners.',
  )

  const bars = qualifying.map((t) => ({ name: t.type, ...t.counts }) as { name: string } & Record<VerdictLabel, number>)

  const editable = (value: string, onChange: (v: string) => void) =>
    editing ? (
      <textarea value={value} onChange={(e) => onChange(e.target.value)} rows={3} className="w-full rounded-sm border border-brand-strong bg-brand-tint p-3 text-[15px] leading-relaxed text-ink" aria-label="Connecting wording" />
    ) : (
      <p className="text-[16px] leading-relaxed text-ink">{value}</p>
    )

  return (
    <Container className="pt-10">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {isHrbp ? (
            <Chip tone="caution">Draft · ready for approval</Chip>
          ) : (
            <Chip tone="brand" icon={<Lock className="h-3 w-3" aria-hidden />}>
              Approved · frozen
            </Chip>
          )}
          <span className="text-[13px] text-muted">
            {isHrbp ? `Requested ${formatDate(org.currentDate)} · only connecting wording is editable, and edits are rechecked` : `Approved ${formatDate(org.currentDate)} by ${hrbp.name}, HR business partner`}
          </span>
        </div>
        <div className="flex gap-3">
          {isHrbp && (
            <>
              <Button variant="secondary" onClick={() => setEditing((e) => !e)}>
                <PenLine className="h-4 w-4" aria-hidden /> {editing ? 'Done editing' : 'Edit wording'}
              </Button>
              <Button onClick={() => notice('Approval freezes this version with approver and date in the full product.')}>
                <CheckCircle2 className="h-4 w-4" aria-hidden /> Approve for leaders
              </Button>
            </>
          )}
          <Button variant="secondary" onClick={() => window.print()}>
            <Download className="h-4 w-4" aria-hidden /> Download or print
          </Button>
        </div>
      </div>

      <article className="print-page mx-auto max-w-[960px] rounded-sm border border-line bg-canvas px-14 py-12 shadow-card">
        <header className="border-b-[3px] border-ink pb-6">
          <Eyebrow tone="brand">Leadership summary · {s.quarter.label}</Eyebrow>
          <h1 className="mt-2 font-serif text-[38px] font-normal leading-[1.1]">Engagement interventions: what was tried and what followed</h1>
          <p className="mt-2 text-sm text-ink-soft">
            {s.units.map((u) => u.name).join(' and ')} · {s.teams} teams · every intervention started by September 30, 2026, with verdicts as of {s.quarter.label} · synthetic data
          </p>
        </header>

        <section className="grid grid-cols-4 gap-6 border-b border-line py-8">
          <Figure value={s.started} label={`interventions started on ${s.startedTeams} teams`} />
          <Figure value={improve?.teams ?? 0} label="teams with a meaningful improvement" />
          <Figure value={noChange?.teams ?? 0} label="teams with no meaningful change" />
          <Figure value={`${Math.round(onTime * 100)}%`} label="of check-ins recorded on time" />
        </section>

        <section className="py-8">
          {editable(intro, setIntro)}
        </section>

        <section className="grid grid-cols-2 gap-10 border-t border-line py-8">
          <div>
            <h2 className="font-serif text-[22px]">What was tried and completed</h2>
            <table className="mt-4 w-full text-left text-[13px]">
              <thead className="border-b border-line text-[11px] uppercase tracking-[0.06em] text-muted">
                <tr>
                  <th className="py-2 font-semibold">Intervention type</th>
                  <th className="py-2 text-right font-semibold">Teams</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {s.byType.map((t) => (
                  <tr key={t.type}>
                    <td className="py-2 text-ink">{t.type}</td>
                    <td className="tabular py-2 text-right text-ink-soft">{t.startedTeams}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 text-[13px] leading-relaxed text-ink-soft">
              {carried} teams carried out their intervention as planned. {otherCompletion} teams were partly carried out, not carried out, missing a check-in, or not yet assessed;
              these states are combined because each covers fewer than 4 teams. Uncategorized &ldquo;Other&rdquo; entries are counted in the total only.
            </p>
          </div>
          <div>
            <h2 className="font-serif text-[22px]">Verdicts by intervention type</h2>
            <div className="mt-4">
              <VerdictBars data={bars} height={150} />
            </div>
            <p className="mt-2 text-[12px] text-muted">Types with verdicts from at least 4 teams. {tooFew.map((t) => t.type).join(' and ')}: too few teams with verdicts to report.</p>
          </div>
        </section>

        <section className="border-t border-line py-8">
          <h2 className="font-serif text-[22px]">What improved, what did not, and what to do next</h2>
          <table className="mt-4 w-full text-left text-[13px]">
            <thead className="border-b border-line text-[11px] uppercase tracking-[0.06em] text-muted">
              <tr>
                <th className="py-2 font-semibold">Intervention type</th>
                <th className="py-2 font-semibold">Verdicts</th>
                <th className="py-2 font-semibold">Tiers · confidence</th>
                <th className="py-2 text-right font-semibold">Outcome change vs similar teams</th>
                <th className="py-2 pl-6 font-semibold">Recommendation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {qualifying.map((t) => (
                <tr key={t.type} className="align-top">
                  <td className="py-3 font-semibold text-ink">{t.type}</td>
                  <td className="py-3 text-ink-soft">
                    {(Object.keys(t.counts) as VerdictLabel[])
                      .filter((l) => t.counts[l])
                      .map((l) => `${t.counts[l]} ${l.toLowerCase()}`)
                      .join(', ')}
                  </td>
                  <td className="py-3 text-ink-soft">
                    Tier {t.tiers.join(' and ')} · {t.confs.join(', ')}
                  </td>
                  <td className="tabular py-3 text-right text-ink">
                    {t.outcomeChange !== undefined && formatChange(t.outcomeChange, 1, t.outcomeMeasure === 'turnover' || t.outcomeMeasure === 'absenteeism' ? 'pp' : 'pts')}
                    <span className="block text-[11px] text-muted">{t.outcomeName.toLowerCase()}</span>
                  </td>
                  <td className="py-3 pl-6">
                    <span
                      className={cx(
                        'inline-block rounded-sm px-2 py-0.5 text-[12px] font-semibold',
                        t.recommendation === 'Consider expanding' && 'bg-brand-tint text-brand-strong',
                        t.recommendation === 'Keep testing' && 'bg-surface text-ink-soft',
                        t.recommendation === 'Review or retire' && 'bg-caution-tint text-caution',
                      )}
                    >
                      {t.recommendation}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-[12px] text-muted">Outcome changes are averages of each verdict&rsquo;s intended-outcome result; Tier 2 results compare with the team&rsquo;s own baseline.</p>
        </section>

        <section className="grid grid-cols-2 gap-10 border-t border-line py-8">
          <div>
            <h2 className="font-serif text-[22px]">Voluntary turnover by quarter</h2>
            <p className="mt-1 text-[12px] text-muted">Average across reportable teams in both units, annualized.</p>
            <div className="mt-3 h-[170px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={s.turnover} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid stroke="var(--color-chart-grid)" vertical={false} />
                  <XAxis dataKey="quarter" tick={{ fill: 'var(--color-muted)', fontSize: 11 }} tickLine={false} axisLine={{ stroke: 'var(--color-chart-grid)' }} interval={1} />
                  <YAxis domain={[26, 42]} tick={{ fill: 'var(--color-muted)', fontSize: 11 }} tickLine={false} axisLine={false} width={34} tickFormatter={(v: number) => `${v}%`} />
                  <Tooltip formatter={(v) => [`${Number(v).toFixed(1)}%`, 'Voluntary turnover']} contentStyle={{ fontSize: 12, borderRadius: 2 }} />
                  <Line dataKey="value" stroke="var(--color-chart-team)" strokeWidth={2.25} dot={{ r: 2.5, fill: 'var(--color-chart-team)', strokeWidth: 0 }} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div>
            <h2 className="font-serif text-[22px]">Follow-through by unit</h2>
            <table className="mt-4 w-full text-left text-[13px]">
              <thead className="border-b border-line text-[11px] uppercase tracking-[0.06em] text-muted">
                <tr>
                  <th className="py-2 font-semibold">Unit</th>
                  <th className="py-2 text-right font-semibold">Teams</th>
                  <th className="py-2 text-right font-semibold">On-time check-ins</th>
                  <th className="py-2 text-right font-semibold">Carried out</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {s.followThrough.map((u) => (
                  <tr key={u.unit.id}>
                    <td className="py-2.5 text-ink">{u.unit.name}</td>
                    <td className="tabular py-2.5 text-right text-ink-soft">{u.teams}</td>
                    <td className="tabular py-2.5 text-right text-ink-soft">{Math.round(u.onTime * 100)}%</td>
                    <td className="tabular py-2.5 text-right text-ink-soft">{Math.round(u.carriedOut * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="border-t border-line py-8">
          <h2 className="font-serif text-[22px]">Main caveats</h2>
          <ul className="mt-3 grid grid-cols-2 gap-x-10 gap-y-2 text-[13px] leading-relaxed text-ink-soft">
            <li>Results do not prove causation: they show what followed each intervention, compared with similar teams where possible.</li>
            <li>Teams that chose an intervention may differ from those that did not, and planning and follow-through alone can bring a lift.</li>
            <li>Overlapping interventions on the same team cannot be separated.</li>
            <li>Teams below the privacy minimum are excluded from every figure; each figure covers at least 4 teams.</li>
            <li>No money figures are shown, and no team or person is named.</li>
            <li>All data is synthetic: a fictional bank&rsquo;s contact centers.</li>
          </ul>
        </section>

        <section className="border-t border-line pt-8">
          {editable(closing, setClosing)}
          <p className="mt-6 text-[11px] text-muted">
            ImpactLoop · {org.ruleVersion} · {org.dataVersion} · Generated {formatDate(org.currentDate)}. Figures are produced by fixed rules; only the connecting wording above is written or edited.
          </p>
        </section>
      </article>
    </Container>
  )
}

function Figure({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div>
      <p className="tabular font-serif text-[44px] font-light leading-none">{value}</p>
      <p className="mt-2 text-[13px] leading-snug text-ink-soft">{label}</p>
    </div>
  )
}
