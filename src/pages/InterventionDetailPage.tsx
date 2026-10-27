import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { ChevronRight, CheckCircle2, CircleDashed, Clock, XCircle, MinusCircle } from 'lucide-react'
import { useRole } from '../components/layout/RoleContext'
import { getIntervention, getInterventionChart, getOrg, isSuppressed, measureName } from '../lib/api'
import { formatDate, formatShortDate, daysBetween } from '../lib/dates'
import { Button, Card, CardHeader, Chip, Container, Eyebrow, KeyValue, SuppressedPanel, Tabs } from '../components/ui/primitives'
import { CaveatsList, DiscussionQuestions, NextStepCard, RateFlag, ShowYourWork, VerdictCard } from '../components/ui/verdict'
import { BeforeAfterChart } from '../components/charts/charts'
import { useDemoNotice } from '../components/ui/DemoNotice'
import NotFoundPage from './NotFoundPage'

export default function InterventionDetailPage() {
  const { id } = useParams()
  const { user } = useRole()
  const notice = useDemoNotice()
  const row = id ? getIntervention(id) : undefined
  const [measure, setMeasure] = useState<'focus' | 'outcome'>('outcome')
  const [showWork, setShowWork] = useState(false)
  if (!row || !user.teamIds.includes(row.team.id)) return <NotFoundPage />
  const { iv, a, team } = row
  const suppressed = isSuppressed(team)
  const chart = getInterventionChart(iv.id, measure === 'focus' ? iv.focusItem : iv.outcome)
  const org = getOrg()

  return (
    <Container>
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 pt-8 text-[13px] text-muted">
        <Link to="/interventions">Interventions</Link>
        <ChevronRight className="h-3.5 w-3.5" aria-hidden />
        <span>{iv.id}</span>
      </nav>
      <header className="flex flex-wrap items-end justify-between gap-6 pb-8 pt-4">
        <div className="max-w-3xl">
          <Eyebrow tone="brand">
            {row.typeLabel} · {team.function} · {row.unitName}
          </Eyebrow>
          <h1 className="mt-2 font-serif text-[40px] font-normal leading-[1.1]">
            {row.typeLabel} on {team.name}
          </h1>
          <p className="mt-3 text-[16px] text-ink-soft">
            Focus item <strong className="font-semibold text-ink">{measureName(iv.focusItem)}</strong> · Intended outcome{' '}
            <strong className="font-semibold text-ink">{measureName(iv.outcome).toLowerCase()}</strong> · Started {formatDate(iv.startDate)}
          </p>
        </div>
        <div className="no-print flex items-center gap-3">
          <Chip tone={row.status === 'Active' ? 'brand' : 'outline'}>{row.status}</Chip>
          {row.status === 'Active' && (
            <>
              <Button variant="secondary" onClick={() => notice('Corrections keep the history in the full product.')}>
                Correct
              </Button>
              <Button variant="secondary" onClick={() => notice('Stopping ends check-ins and records the team’s choice.')}>
                Stop intervention
              </Button>
            </>
          )}
        </div>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)_360px] gap-8">
        <div className="space-y-8">
          <VerdictCard a={a} teamName={team.name} typeLabel={row.typeLabel} />

          {suppressed ? (
            <SuppressedPanel teamName={team.name} />
          ) : (
            chart && (
              <Card>
                <CardHeader
                  eyebrow={a.tier === 3 ? 'Supporting chart · team vs similar teams' : 'Supporting chart · team vs its baseline'}
                  title="Headline measures by quarter"
                />
                <div className="px-6 pt-4">
                  <Tabs
                    label="Headline measure"
                    value={measure}
                    onChange={setMeasure}
                    options={[
                      { value: 'outcome', label: measureName(iv.outcome) },
                      { value: 'focus', label: measureName(iv.focusItem) },
                    ]}
                  />
                </div>
                <div className="px-6 py-5">
                  <BeforeAfterChart chart={chart} teamLabel={team.name} />
                  <p className="mt-3 text-[12px] leading-relaxed text-muted">
                    Baseline: {a.plan.baseline.length} quarters before the start. {a.plan.skipped.length ? 'The quarter in between is skipped. ' : ''}
                    {a.tier === 3 && a.comparison ? `Comparison: ${a.comparison.description}, shown as one combined average. ` : ''}
                    {a.plan.after.length ? `Shaded: after quarters used (${a.plan.after.length} of 4).` : 'No after quarter has arrived yet.'}
                  </p>
                </div>
              </Card>
            )
          )}

          <Card>
            <CardHeader
              eyebrow="Show your work"
              title="Data, method, and rules behind this result"
              action={
                <Button variant="ghost" size="sm" onClick={() => setShowWork((s) => !s)} aria-expanded={showWork}>
                  {showWork ? 'Hide details' : 'Show details'}
                </Button>
              }
            />
            {showWork ? (
              <div className="px-6 py-3">
                <ShowYourWork a={a} teamName={team.name} members={team.members} startDate={iv.startDate} loggedDate={iv.loggedDate} />
              </div>
            ) : (
              <p className="px-6 py-4 text-sm text-ink-soft">
                Baseline, comparison group size and criteria, method, {org.ruleVersion.toLowerCase()}, confidence reasons, overlaps, limitations, and what would change the result.
              </p>
            )}
          </Card>
          <RateFlag />
        </div>

        <aside className="space-y-6">
          <NextStepCard a={a} />
          <Card className="p-6">
            <Eyebrow className="mb-4">Intervention details</Eyebrow>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4">
              <KeyValue label="Team">{team.name}</KeyValue>
              <KeyValue label="Owner">{iv.owner}</KeyValue>
              <KeyValue label="Logged">
                {formatShortDate(iv.loggedDate)}
                {daysBetween(iv.startDate, iv.loggedDate) > 0 && <span className="block text-[12px] text-muted">{daysBetween(iv.startDate, iv.loggedDate)} days after start</span>}
              </KeyValue>
              <KeyValue label="Check-in interval">Every {iv.checkInWeeks} weeks</KeyValue>
              <KeyValue label="Completion">{row.status === 'Stopped' ? 'Stopped' : a.completion}</KeyValue>
              <KeyValue label="Status">{row.status}</KeyValue>
            </dl>
          </Card>
          <Card>
            <CardHeader eyebrow="Completion check-ins" title={`${iv.checkIns.filter((c) => c.recorded).length} recorded`} />
            <ul className="max-h-[320px] divide-y divide-line overflow-y-auto">
              {[...iv.checkIns].reverse().map((c) => {
                const late = c.recorded && daysBetween(c.due, c.recorded) > 7
                const overdue = !c.recorded && c.due < org.currentDate
                const icon = !c.recorded ? (
                  overdue ? <XCircle className="h-4 w-4 text-caution" aria-hidden /> : <CircleDashed className="h-4 w-4 text-muted" aria-hidden />
                ) : c.response === 'Done as planned' ? (
                  <CheckCircle2 className="h-4 w-4 text-brand-strong" aria-hidden />
                ) : c.response === 'Partly done' ? (
                  <MinusCircle className="h-4 w-4 text-caution" aria-hidden />
                ) : (
                  <XCircle className="h-4 w-4 text-danger" aria-hidden />
                )
                return (
                  <li key={c.due} className="flex items-center justify-between gap-3 px-6 py-2.5 text-[13px]">
                    <span className="flex items-center gap-2">
                      {icon}
                      <span className="text-ink">{c.recorded ? c.response : overdue ? 'Overdue' : 'Upcoming'}</span>
                    </span>
                    <span className="flex items-center gap-2 text-muted">
                      {late && <Chip tone="caution" icon={<Clock className="h-3 w-3" aria-hidden />}>Late</Chip>}
                      Due {formatShortDate(c.due)}
                    </span>
                  </li>
                )
              })}
            </ul>
          </Card>
          <Card className="p-6">
            <Eyebrow className="mb-3">Caveats</Eyebrow>
            <CaveatsList a={a} />
          </Card>
          <Card className="p-6">
            <Eyebrow className="mb-3">Discussion questions</Eyebrow>
            <DiscussionQuestions focus={measureName(iv.focusItem)} />
          </Card>
        </aside>
      </div>
    </Container>
  )
}
