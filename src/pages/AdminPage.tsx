import { CalendarPlus, RotateCcw, UserPlus } from 'lucide-react'
import { getNextQuarter, getOrg, getTeams, getUnits, getUsers } from '../lib/api'
import { formatDate } from '../lib/dates'
import { Button, Card, CardHeader, Chip, Container, Eyebrow, PageHeader } from '../components/ui/primitives'
import { useDemoNotice } from '../components/ui/DemoNotice'

const CHECKS = [
  'Required fields present',
  'Valid values and units',
  'Responses within headcount',
  'Known teams only',
  'Quarter follows the latest loaded quarter',
  'Synthetic marker present',
  'No person-level fields or free text beyond “Other” names',
]

export default function AdminPage() {
  const notice = useDemoNotice()
  const org = getOrg()
  const next = getNextQuarter()
  const users = getUsers()
  const teams = getTeams('hrbp')
  return (
    <Container>
      <PageHeader
        eyebrow="Administration"
        title="Keep ImpactLoop running"
        description="Accounts are invitation-only, and each account has one role. Administrators manage data loads but do not see results."
        actions={
          <Button onClick={() => notice('Invitations are not sent from this prototype.')}>
            <UserPlus className="h-4 w-4" aria-hidden /> Invite account
          </Button>
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)_400px] gap-8">
        <div className="space-y-8">
          <Card>
            <CardHeader eyebrow="Accounts" title={`${users.length} demo accounts`} />
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
                <tr>
                  <th className="px-6 py-3 font-semibold">Name</th>
                  <th className="px-3 py-3 font-semibold">Role</th>
                  <th className="px-6 py-3 font-semibold">Linked to</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {users.map((u) => (
                  <tr key={u.role}>
                    <td className="px-6 py-3 font-semibold text-ink">{u.name}</td>
                    <td className="px-3 py-3 text-ink-soft">{u.roleLabel}</td>
                    <td className="px-6 py-3 text-ink-soft">{u.scope}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
          <Card>
            <CardHeader eyebrow="Units" title="Sites and teams" />
            <div className="grid grid-cols-2 gap-6 px-6 py-5">
              {getUnits().map((u) => (
                <div key={u.id}>
                  <p className="text-sm font-semibold text-ink">{u.name}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-ink-soft">
                    {teams
                      .filter((t) => t.unitId === u.id)
                      .map((t) => t.name)
                      .join(', ')}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        </div>
        <div className="space-y-6">
          <Card className="p-6">
            <Eyebrow tone="brand">Quarterly data</Eyebrow>
            <p className="mt-2 font-serif text-[24px] leading-tight">Current date: {formatDate(org.currentDate)}</p>
            <p className="mt-1 text-[13px] text-ink-soft">
              {org.dataVersion}. Adding {next.label} moves the current date to {formatDate(next.arrives)}, reassesses every intervention, and notifies users.
            </p>
            <div className="mt-4 flex gap-3">
              <Button onClick={() => notice('Quarter loads are not part of this prototype.')}>
                <CalendarPlus className="h-4 w-4" aria-hidden /> Add next quarter
              </Button>
              <Button variant="secondary" onClick={() => notice('Reset restores the original data and keeps accounts, the risk register, test reports, and audit logs.')}>
                <RotateCcw className="h-4 w-4" aria-hidden /> Reset
              </Button>
            </div>
          </Card>
          <Card>
            <CardHeader eyebrow="Load checks" title="Every load is validated" />
            <ul className="divide-y divide-line">
              {CHECKS.map((c) => (
                <li key={c} className="flex items-center justify-between gap-3 px-6 py-2.5 text-[13px]">
                  <span className="text-ink-soft">{c}</span>
                  <Chip tone="brand">Passed</Chip>
                </li>
              ))}
            </ul>
            <p className="border-t border-line px-6 py-3 text-[12px] text-muted">Last load: Q3 2026 bundle, {formatDate(org.currentDate)}. Failures are rejected with plain errors.</p>
          </Card>
        </div>
      </div>
    </Container>
  )
}
