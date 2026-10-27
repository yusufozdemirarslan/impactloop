import { Link } from 'react-router'
import { AlertCircle, ArrowRight, ClipboardCheck, Tag, ShieldOff, CircleHelp, Ban } from 'lucide-react'
import { useRole } from '../components/layout/RoleContext'
import { getDashboard, getLatestQuarter, getLeadershipSummary, getOrg } from '../lib/api'
import { formatDate, formatShortDate } from '../lib/dates'
import { ButtonLink, Card, CardHeader, Chip, Container, Eyebrow, PageHeader, StatTile, TextLink } from '../components/ui/primitives'
import { ConfidenceMeter, TierBadge, VerdictBadge } from '../components/ui/verdict'
import type { InterventionRow } from '../lib/api'

export default function HomePage() {
  const { role } = useRole()
  return role === 'leader' ? <LeaderHome /> : <WorkHome />
}

function FeaturedBand({ eyebrow, title, text, to, cta }: { eyebrow: string; title: string; text: string; to: string; cta: string }) {
  return (
    <section className="bg-brand-deep text-on-dark">
      <Container className="grid grid-cols-[1fr_auto] items-center gap-10 py-14">
        <div className="max-w-3xl">
          <Eyebrow tone="light">{eyebrow}</Eyebrow>
          <h2 className="mt-3 font-serif text-[40px] font-light leading-[1.1] !text-on-dark">{title}</h2>
          <p className="mt-4 text-[17px] leading-relaxed text-on-dark-muted">{text}</p>
        </div>
        <ButtonLink to={to} variant="inverse" size="lg">
          {cta} <ArrowRight className="h-4 w-4" aria-hidden />
        </ButtonLink>
      </Container>
    </section>
  )
}

function WorkHome() {
  const { role, user } = useRole()
  const d = getDashboard(role)
  const q = getLatestQuarter()
  const org = getOrg()
  const isHrbp = role === 'hrbp'
  const pct = (v: number | null) => (v === null ? '—' : `${Math.round(v * 100)}%`)
  return (
    <>
      <Container>
        <PageHeader
          eyebrow={`Home · ${user.scope}`}
          title={isHrbp ? 'Interventions across your units' : 'Your teams’ interventions'}
          description={`${q.label} results arrived ${formatDate(org.currentDate)}, and every intervention was reassessed. Verdicts compare each team with its own baseline and with similar teams.`}
        />
        <div className="grid grid-cols-4 gap-8 pb-14">
          <StatTile label="Interventions logged" value={d.kpis.interventions} sub={`${d.kpis.active} active across ${d.kpis.teams} team${d.kpis.teams === 1 ? '' : 's'}`} link="/interventions" linkText="View interventions" />
          <StatTile label="Verdicts available" value={d.kpis.verdicts} sub={`${d.kpis.improvements} with a meaningful improvement`} link="/interventions" linkText="See verdicts" />
          <StatTile label="Check-ins on time" value={pct(d.kpis.onTimeShare)} sub={`${d.kpis.overdue} check-in${d.kpis.overdue === 1 ? '' : 's'} overdue`} link="/check-ins" linkText="Record check-ins" />
          <StatTile
            label="Logged since annual survey"
            value={
              <>
                {d.kpis.loggedSinceAnnual}
                <span className="text-[28px] text-muted"> / {d.kpis.teams}</span>
              </>
            }
            sub="Teams with an intervention logged since the December 2025 survey"
            link="/teams"
            linkText="Team results"
          />
        </div>
      </Container>

      <FeaturedBand
        eyebrow="Ask ImpactLoop"
        title="Did your last intervention make a difference?"
        text="Ask in plain language. You get a verdict with its confidence, a chart against similar teams, the caveats, and a recommended next step."
        to="/ask"
        cta="Ask a question"
      />

      <Container className="grid grid-cols-[1.6fr_1fr] gap-8 pt-14">
        <Card>
          <CardHeader eyebrow="Latest results" title="Recent interventions and their verdicts" action={<TextLink to="/interventions">All interventions</TextLink>} />
          <ul className="divide-y divide-line">
            {d.recentVerdicts.slice(0, 6).map((r) => (
              <VerdictRow key={r.iv.id} r={r} />
            ))}
          </ul>
        </Card>
        <Card>
          <CardHeader eyebrow="Notices" title="Needs attention" />
          <ul className="divide-y divide-line">
            {d.needsAttention.map((r) => (
              <AttentionRow key={r.iv.id} r={r} isHrbp={isHrbp} />
            ))}
          </ul>
          <p className="border-t border-line px-6 py-3 text-[12px] text-muted">Reminders and notices appear in the app only, never by email or text.</p>
        </Card>
      </Container>

      <Container className="pt-14">
        <Card>
          <CardHeader
            eyebrow="Intervention dashboard"
            title={isHrbp ? 'Every team in your units' : 'Your teams'}
            action={<span className="text-[12px] text-muted">Listed alphabetically. Teams cannot be sorted, ranked, or scored.</span>}
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
                <tr>
                  <th className="px-6 py-3 font-semibold">Team</th>
                  <th className="px-3 py-3 font-semibold">Unit</th>
                  <th className="px-3 py-3 font-semibold">Interventions</th>
                  <th className="px-3 py-3 font-semibold">Completion</th>
                  <th className="px-3 py-3 font-semibold">Latest verdict</th>
                  <th className="px-3 py-3 font-semibold">Logged since annual survey</th>
                  <th className="px-3 py-3 font-semibold">On-time check-ins</th>
                  <th className="px-6 py-3 font-semibold">Overdue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {d.rows.map((row) => (
                  <tr key={row.team.id} className="hover:bg-surface-raised">
                    <td className="px-6 py-3">
                      <Link to={`/teams/${row.team.id}`} className="font-semibold">
                        {row.team.name}
                      </Link>
                      <div className="text-[12px] text-muted">{row.team.function}</div>
                    </td>
                    <td className="px-3 py-3 text-ink-soft">{row.unitName}</td>
                    <td className="px-3 py-3">
                      {row.interventions.map((r) => (
                        <Link key={r.iv.id} to={`/interventions/${r.iv.id}`} className="block text-[13px]">
                          {r.typeLabel}
                        </Link>
                      ))}
                    </td>
                    <td className="px-3 py-3 text-ink-soft">{row.latest?.status === 'Stopped' ? 'Stopped' : row.latest?.a.completion}</td>
                    <td className="px-3 py-3">{row.latest && <VerdictBadge a={row.latest.a} size="sm" />}</td>
                    <td className="px-3 py-3 text-ink-soft">{row.loggedSinceAnnual ? 'Yes' : 'No'}</td>
                    <td className="tabular px-3 py-3 text-ink-soft">{pct(row.onTimeShare)}</td>
                    <td className="tabular px-6 py-3">{row.overdue > 0 ? <Chip tone="caution">{row.overdue}</Chip> : <span className="text-muted">0</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </Container>
    </>
  )
}

function VerdictRow({ r }: { r: InterventionRow }) {
  return (
    <li>
      <Link to={`/interventions/${r.iv.id}`} className="grid grid-cols-[1fr_auto] items-center gap-4 px-6 py-4 text-ink no-underline hover:bg-surface-raised hover:no-underline">
        <div className="min-w-0">
          <Eyebrow>
            {r.typeLabel} · {r.team.name}
          </Eyebrow>
          <div className="mt-1.5 flex flex-wrap items-center gap-3">
            <VerdictBadge a={r.a} />
            <TierBadge a={r.a} />
          </div>
          <p className="mt-1.5 text-[13px] text-ink-soft">Next step: {r.a.nextStep}</p>
        </div>
        <div className="text-right">
          {r.a.confidence ? <ConfidenceMeter confidence={r.a.confidence} /> : <span className="text-[12px] text-muted">{r.a.earliestVerdictDate ? `Earliest verdict ${formatShortDate(r.a.earliestVerdictDate)}` : 'No verdict'}</span>}
          <p className="mt-1 text-[12px] text-muted">Started {formatShortDate(r.iv.startDate)}</p>
        </div>
      </Link>
    </li>
  )
}

function AttentionRow({ r, isHrbp }: { r: InterventionRow; isHrbp: boolean }) {
  let icon = <AlertCircle className="h-4 w-4 text-caution" aria-hidden />
  let title = ''
  let text = ''
  let to = `/interventions/${r.iv.id}`
  if (r.overdue > 0) {
    icon = <ClipboardCheck className="h-4 w-4 text-caution" aria-hidden />
    title = `${r.overdue} overdue check-in${r.overdue === 1 ? '' : 's'}`
    text = `${r.typeLabel} on ${r.team.name}. Completion stays unknown until a check-in is recorded.`
    to = '/check-ins'
  } else if (r.a.state === 'not-carried-out') {
    icon = <Ban className="h-4 w-4 text-caution" aria-hidden />
    title = 'Not carried out'
    text = `${r.typeLabel} on ${r.team.name}: ${r.a.nextStep.toLowerCase()}.`
  } else if (r.iv.type === 'Other' && !r.iv.categorized) {
    icon = <Tag className="h-4 w-4 text-info" aria-hidden />
    title = 'Uncategorized “Other” entry'
    text = `${r.typeLabel} on ${r.team.name}. ${isHrbp ? 'Categorize it so it can join the playbook.' : 'Your HR business partner will categorize it.'}`
    to = isHrbp ? '/menu' : to
  } else if (r.a.state === 'completion-unknown') {
    icon = <CircleHelp className="h-4 w-4 text-caution" aria-hidden />
    title = 'Completion unknown'
    text = `${r.typeLabel} on ${r.team.name}.`
  } else {
    icon = <ShieldOff className="h-4 w-4 text-muted" aria-hidden />
    title = r.a.stateLabel
    text = r.team.name
  }
  return (
    <li>
      <Link to={to} className="flex gap-3 px-6 py-4 text-ink no-underline hover:bg-surface-raised hover:no-underline">
        <span className="mt-0.5">{icon}</span>
        <span>
          <span className="block text-sm font-semibold">{title}</span>
          <span className="block text-[13px] leading-snug text-ink-soft">{text}</span>
        </span>
      </Link>
    </li>
  )
}

function LeaderHome() {
  const s = getLeadershipSummary()
  const org = getOrg()
  return (
    <>
      <Container>
        <PageHeader
          eyebrow="Home · Dashboard by unit"
          title="Engagement interventions by unit"
          description={`Unit-level follow-through and results as of ${s.quarter.label}. Leaders see units only; figures cover at least 4 teams each and name no team or person.`}
        />
        <div className="grid grid-cols-2 gap-8 pb-14">
          {s.followThrough.map((u) => (
            <Card key={u.unit.id} className="p-8">
              <Eyebrow tone="brand">Unit</Eyebrow>
              <h2 className="mt-1 font-serif text-[28px]">{u.unit.name}</h2>
              <div className="mt-6 grid grid-cols-3 gap-6">
                <StatTile label="Teams" value={u.teams} sub="with an intervention logged" />
                <StatTile label="Check-ins on time" value={`${Math.round(u.onTime * 100)}%`} sub="of recorded check-ins" />
                <StatTile label="Carried out" value={`${Math.round(u.carriedOut * 100)}%`} sub="of assessed interventions" />
              </div>
            </Card>
          ))}
        </div>
      </Container>
      <FeaturedBand
        eyebrow="Leadership summary"
        title={`${s.quarter.label} intervention results are ready to read`}
        text={`One page covering every intervention started by the end of the quarter, approved by your HR business partner on ${formatDate(org.currentDate)}.`}
        to="/summary"
        cta="Read the summary"
      />
    </>
  )
}
