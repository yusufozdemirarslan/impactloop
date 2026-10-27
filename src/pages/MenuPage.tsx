import { Plus, Tag } from 'lucide-react'
import { useRole } from '../components/layout/RoleContext'
import { getDashboard, getMenu, measureName } from '../lib/api'
import { formatShortDate } from '../lib/dates'
import { Button, Card, CardHeader, Chip, Container, PageHeader } from '../components/ui/primitives'
import { useDemoNotice } from '../components/ui/DemoNotice'

export default function MenuPage() {
  const { role } = useRole()
  const notice = useDemoNotice()
  const menu = getMenu()
  const uncategorized = role === 'hrbp' ? getDashboard('hrbp').uncategorized : []
  const canEdit = role === 'hrbp'
  return (
    <Container>
      <PageHeader
        eyebrow="Intervention menu"
        title="The options teams log from"
        description="Five options plus “Other.” Options are team-wide and never change the survey. Adding, editing, or retiring an option never alters past entries."
        actions={
          canEdit && (
            <Button onClick={() => notice('Adding menu options is not part of this prototype.')}>
              <Plus className="h-4 w-4" aria-hidden /> Add option
            </Button>
          )
        }
      />
      <div className="grid grid-cols-[minmax(0,1fr)_380px] gap-8">
        <Card>
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Option</th>
                <th className="px-3 py-3 font-semibold">Definition of done</th>
                <th className="px-3 py-3 font-semibold">Suggested focus · outcome</th>
                <th className="px-6 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {menu.map((m) => (
                <tr key={m.type} className="align-top">
                  <td className="px-6 py-4">
                    <span className="font-semibold text-ink">{m.type}</span>
                    <span className="block text-[13px] text-ink-soft">{m.description}</span>
                  </td>
                  <td className="px-3 py-4 text-[13px] text-ink-soft">{m.definitionOfDone}</td>
                  <td className="px-3 py-4 text-[13px] text-ink-soft">
                    {measureName(m.focusItem)}
                    <span className="block">{measureName(m.outcome)}</span>
                  </td>
                  <td className="px-6 py-4">
                    <Chip tone="brand">{m.status}</Chip>
                    {canEdit && (
                      <button onClick={() => notice('Editing menu options is not part of this prototype.')} className="mt-2 block text-[13px] font-semibold text-brand-strong">
                        Edit
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card className="self-start">
          <CardHeader eyebrow="&ldquo;Other&rdquo; entries" title="Waiting to be categorized" />
          {uncategorized.length ? (
            <ul className="divide-y divide-line">
              {uncategorized.map((r) => (
                <li key={r.iv.id} className="px-6 py-4">
                  <p className="flex items-center gap-2 text-sm font-semibold text-ink">
                    <Tag className="h-4 w-4 text-info" aria-hidden /> {r.iv.otherName}
                  </p>
                  <p className="mt-0.5 text-[13px] text-ink-soft">
                    {r.team.name} · started {formatShortDate(r.iv.startDate)} · {measureName(r.iv.focusItem)}
                  </p>
                  <select
                    defaultValue=""
                    onChange={() => notice('Categorizing is not saved in this prototype.')}
                    className="mt-3 h-9 w-full rounded-sm border border-line-strong bg-canvas px-2 text-sm"
                    aria-label={`Categorize ${r.iv.otherName}`}
                  >
                    <option value="" disabled>
                      Categorize as…
                    </option>
                    {menu.map((m) => (
                      <option key={m.type}>{m.type}</option>
                    ))}
                    <option>Keep as Other</option>
                  </select>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-6 py-4 text-sm text-ink-soft">HR business partners categorize &ldquo;Other&rdquo; entries so they can join the playbook. None are waiting in your scope.</p>
          )}
          <p className="border-t border-line px-6 py-3 text-[12px] text-muted">&ldquo;Other&rdquo; entries can receive verdicts but join the playbook only after they are categorized.</p>
        </Card>
      </div>
    </Container>
  )
}
