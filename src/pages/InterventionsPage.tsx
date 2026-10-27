import { useState } from 'react'
import { Link } from 'react-router'
import { Plus } from 'lucide-react'
import { useRole } from '../components/layout/RoleContext'
import { getInterventions, getMenu, getUnits, measureName, type InterventionRow } from '../lib/api'
import { formatShortDate } from '../lib/dates'
import { ButtonLink, Card, Container, PageHeader, Select, Tabs, TextLink } from '../components/ui/primitives'
import { ConfidenceMeter, TierBadge, VerdictBadge } from '../components/ui/verdict'

type View = 'all' | 'verdicts' | 'waiting' | 'attention' | 'ended'

const inView = (r: InterventionRow, v: View) => {
  if (v === 'all') return true
  if (v === 'verdicts') return r.a.state === 'verdict'
  if (v === 'waiting') return ['descriptive', 'not-reportable', 'unreliable'].includes(r.a.state)
  if (v === 'attention') return ['completion-unknown', 'not-carried-out'].includes(r.a.state) || r.overdue > 0
  return r.status !== 'Active'
}

export default function InterventionsPage() {
  const { role } = useRole()
  const rows = getInterventions(role)
  const [view, setView] = useState<View>('all')
  const [unit, setUnit] = useState('all')
  const [type, setType] = useState('all')
  const filtered = rows.filter((r) => inView(r, view) && (unit === 'all' || r.team.unitId === unit) && (type === 'all' || r.iv.type === type))
  const count = (v: View) => rows.filter((r) => inView(r, v)).length

  return (
    <Container>
      <PageHeader
        eyebrow="Interventions"
        title="Logged interventions"
        description="Every intervention your role can see, with whether it was carried out and its current result. Listed by team, then start date."
        actions={
          <>
            {role === 'hrbp' && (
              <ButtonLink to="/menu" variant="secondary">
                Manage menu
              </ButtonLink>
            )}
            <ButtonLink to="/log">
              <Plus className="h-4 w-4" aria-hidden /> Log intervention
            </ButtonLink>
          </>
        }
      />
      <div className="flex flex-wrap items-end justify-between gap-6">
        <Tabs
          label="Result filter"
          value={view}
          onChange={setView}
          options={[
            { value: 'all', label: 'All', count: count('all') },
            { value: 'verdicts', label: 'With a verdict', count: count('verdicts') },
            { value: 'waiting', label: 'No verdict yet', count: count('waiting') },
            { value: 'attention', label: 'Needs attention', count: count('attention') },
            { value: 'ended', label: 'Stopped or final', count: count('ended') },
          ]}
        />
        <div className="flex gap-4 pb-2">
          {role === 'hrbp' && (
            <Select label="Unit" value={unit} onChange={setUnit} options={[{ value: 'all', label: 'All units' }, ...getUnits().map((u) => ({ value: u.id, label: u.name }))]} className="w-48" />
          )}
          <Select
            label="Intervention type"
            value={type}
            onChange={setType}
            options={[{ value: 'all', label: 'All types' }, ...getMenu().map((m) => ({ value: m.type, label: m.type })), { value: 'Other', label: 'Other' }]}
            className="w-56"
          />
        </div>
      </div>

      <Card className="mt-6">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
            <tr>
              <th className="px-6 py-3 font-semibold">Team</th>
              <th className="px-3 py-3 font-semibold">Intervention</th>
              <th className="px-3 py-3 font-semibold">Focus item · intended outcome</th>
              <th className="px-3 py-3 font-semibold">Started</th>
              <th className="px-3 py-3 font-semibold">Carried out?</th>
              <th className="px-3 py-3 font-semibold">Current result</th>
              <th className="px-6 py-3 font-semibold">Confidence</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.map((r) => (
              <tr key={r.iv.id} className="align-top hover:bg-surface-raised">
                <td className="px-6 py-4">
                  <span className="font-semibold text-ink">{r.team.name}</span>
                  <div className="text-[12px] text-muted">{r.unitName}</div>
                </td>
                <td className="px-3 py-4">
                  <Link to={`/interventions/${r.iv.id}`} className="font-semibold">
                    {r.typeLabel}
                  </Link>
                  <div className="text-[12px] text-muted">
                    {r.iv.id} · {r.status}
                  </div>
                </td>
                <td className="px-3 py-4 text-ink-soft">
                  {measureName(r.iv.focusItem)}
                  <div className="text-[13px]">{measureName(r.iv.outcome)}</div>
                </td>
                <td className="tabular px-3 py-4 text-ink-soft">
                  {formatShortDate(r.iv.startDate)}
                  <div className="text-[12px] text-muted">Logged {formatShortDate(r.iv.loggedDate)}</div>
                </td>
                <td className="px-3 py-4 text-ink-soft">
                  {r.status === 'Stopped' ? 'Stopped by the team' : r.a.completion}
                  {r.overdue > 0 && <div className="text-[12px] font-semibold text-caution">{r.overdue} check-ins overdue</div>}
                </td>
                <td className="px-3 py-4">
                  <VerdictBadge a={r.a} size="sm" />
                  <div className="mt-1">
                    <TierBadge a={r.a} />
                  </div>
                </td>
                <td className="px-6 py-4">{r.a.confidence ? <ConfidenceMeter confidence={r.a.confidence} /> : <span className="text-[12px] text-muted">No verdict</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length === 0 && (
          <div className="px-6 py-10 text-center text-sm text-ink-soft">
            No interventions match these filters. <TextLink to="/log">Log an intervention</TextLink>
          </div>
        )}
      </Card>
    </Container>
  )
}
