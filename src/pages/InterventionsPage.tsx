import { Link, useSearchParams } from 'react-router'
import { Plus } from 'lucide-react'
import type { InterventionsDto, ShownIntervention } from '../types'
import { useApi } from '../lib/api'
import { formatShortDate } from '../lib/format'
import { useAuth } from '../components/layout/AuthContext'
import { Button, ButtonLink, Card, Chip, Container, PageHeader, Tabs } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { TierBadge, VerdictBadge } from '../components/ui/verdict'

type Tab = 'all' | 'active' | 'final' | 'stopped'
type Status = ShownIntervention['status']

const TABS: { value: Tab; label: string; status?: Status; empty?: { title: string; text: string } }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active', status: 'Active', empty: { title: 'No active interventions', text: 'Every intervention has stopped or reached its final verdict.' } },
  { value: 'final', label: 'Final verdict', status: 'Final verdict', empty: { title: 'No final verdicts yet', text: 'A final verdict arrives with the fourth after quarter.' } },
  { value: 'stopped', label: 'Stopped', status: 'Stopped', empty: { title: 'No stopped interventions', text: 'No team has stopped an intervention.' } },
]

const inTab = (t: (typeof TABS)[number], iv: ShownIntervention) => !t.status || iv.status === t.status

export default function InterventionsPage() {
  const state = useApi<InterventionsDto>('/interventions')
  return (
    <Loadable state={state} label="Loading interventions">
      {(d) => <InterventionsView rows={d.interventions} />}
    </Loadable>
  )
}

function InterventionsView({ rows }: { rows: ShownIntervention[] }) {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const tab = TABS.find((t) => t.value === params.get('status')) ?? TABS[0]
  const setTab = (v: Tab) => setParams(v === 'all' ? {} : { status: v }, { replace: true })
  const shown = rows.filter((iv) => inTab(tab, iv))
  return (
    <Container>
      <PageHeader
        eyebrow="Interventions"
        title="Logged interventions"
        description="Every intervention you can see, listed by team, then start date."
        actions={
          user.screens.includes('menu') ? (
            <ButtonLink to="/menu" variant="secondary">
              Manage menu
            </ButtonLink>
          ) : undefined
        }
      />
      {rows.length === 0 ? (
        <EmptyState
          title="No interventions logged yet"
          text="Interventions your teams log appear here with their current result and next step."
          action={
            user.screens.includes('log') ? (
              <ButtonLink to="/log" size="sm">
                <Plus className="h-4 w-4" aria-hidden /> Log intervention
              </ButtonLink>
            ) : undefined
          }
        />
      ) : (
        <>
          <Tabs label="Status" value={tab.value} onChange={setTab} options={TABS.map((t) => ({ value: t.value, label: t.label, count: rows.filter((iv) => inTab(t, iv)).length }))} />
          {shown.length === 0 && tab.empty ? (
            <EmptyState
              className="mt-6"
              title={tab.empty.title}
              text={tab.empty.text}
              action={
                <Button variant="secondary" size="sm" onClick={() => setTab('all')}>
                  Show all interventions
                </Button>
              }
            />
          ) : (
            <Card className="mt-6">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
                    <tr>
                      <th scope="col" className="px-6 py-3 font-semibold">
                        Team
                      </th>
                      <th scope="col" className="px-3 py-3 font-semibold">
                        Intervention
                      </th>
                      <th scope="col" className="px-3 py-3 font-semibold">
                        Started
                      </th>
                      <th scope="col" className="px-3 py-3 font-semibold">
                        Current result
                      </th>
                      <th scope="col" className="px-6 py-3 font-semibold">
                        Next step
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {shown.map((iv) => (
                      <tr key={iv.id} className="align-top hover:bg-surface-raised">
                        <td className="whitespace-nowrap px-6 py-4 font-semibold text-ink">{iv.teamName}</td>
                        <td className="px-3 py-4">
                          <Link to={`/interventions/${iv.id}`} className="font-semibold">
                            {iv.typeLabel}
                          </Link>
                          {tab.value === 'all' && iv.status === 'Final verdict' && <div className="text-[12px] text-muted">Final verdict</div>}
                          {iv.overdue > 0 && (
                            <div className="mt-1.5">
                              <Chip tone="caution">
                                {iv.overdue} check-in{iv.overdue === 1 ? '' : 's'} overdue
                              </Chip>
                            </div>
                          )}
                        </td>
                        <td className="tabular whitespace-nowrap px-3 py-4 text-ink-soft">{formatShortDate(iv.startDate)}</td>
                        <td className="px-3 py-4">
                          <VerdictBadge a={iv.assessment} size="sm" />
                          <div className="mt-1">
                            <TierBadge a={iv.assessment} />
                          </div>
                        </td>
                        <td className="px-6 py-4 text-[13px] leading-snug text-ink-soft">{iv.assessment.nextStep}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </Container>
  )
}
