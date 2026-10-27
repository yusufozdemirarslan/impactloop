import { Link } from 'react-router'
import { Clock } from 'lucide-react'
import { useRole } from '../components/layout/RoleContext'
import { getCheckInHistory, getCheckInsDue, getOrg, getReviewQuestions } from '../lib/api'
import { formatDate, formatShortDate, daysBetween } from '../lib/dates'
import { Button, Card, CardHeader, Chip, Container, Eyebrow, PageHeader } from '../components/ui/primitives'
import { useDemoNotice } from '../components/ui/DemoNotice'

export default function CheckInsPage() {
  const { role } = useRole()
  const notice = useDemoNotice()
  const org = getOrg()
  const due = getCheckInsDue(role)
  const overdue = due.filter((d) => d.overdue)
  const upcoming = due.filter((d) => !d.overdue).slice(0, 6)
  const history = getCheckInHistory(role).slice(0, 14)
  const [q1, q2] = getReviewQuestions()
  const record = (choice: string) => notice(`“${choice}” was not recorded. In the full product, the intervention is reassessed straight away.`)

  const Due = ({ d }: { d: (typeof due)[number] }) => (
    <li className="grid grid-cols-[1fr_auto] items-center gap-6 px-6 py-5">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/interventions/${d.row.iv.id}`} className="text-[15px] font-semibold">
            {d.row.typeLabel}
          </Link>
          <span className="text-sm text-ink-soft">· {d.row.team.name}</span>
          {d.overdue ? (
            <Chip tone="caution">{daysBetween(d.checkIn.due, org.currentDate)} days overdue</Chip>
          ) : (
            <Chip tone="outline">Due {formatShortDate(d.checkIn.due)}</Chip>
          )}
        </div>
        <p className="mt-1 text-[13px] text-ink-soft">
          Due {formatDate(d.checkIn.due)} · every {d.row.iv.checkInWeeks} weeks · owner: {d.row.iv.owner}
        </p>
      </div>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => record('Done as planned')}>
          Done as planned
        </Button>
        <Button size="sm" variant="secondary" onClick={() => record('Partly done')}>
          Partly done
        </Button>
        <Button size="sm" variant="secondary" onClick={() => record('Not done')}>
          Not done
        </Button>
      </div>
    </li>
  )

  return (
    <Container>
      <PageHeader
        eyebrow="Check-ins"
        title="Did we do what we said we would?"
        description="One tap per check-in. Check-ins in after quarters decide whether an intervention was carried out, and up to seven days late still counts as on time."
      />
      <section className="mb-10 grid grid-cols-3 gap-6 rounded-sm bg-surface px-8 py-6">
        <div className="col-span-2">
          <Eyebrow className="mb-2">The two review questions</Eyebrow>
          <ol className="space-y-1 font-serif text-[20px] italic leading-snug text-ink">
            <li>1. &ldquo;{q1}&rdquo;</li>
            <li>2. &ldquo;{q2}&rdquo;</li>
          </ol>
        </div>
        <dl className="space-y-2 text-[13px] text-ink-soft">
          <div>
            <dt className="inline font-semibold text-ink">Done as planned</dt> <dd className="inline">80% or more of the plan</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink">Partly done</dt> <dd className="inline">50% to 79%</dd>
          </div>
          <div>
            <dt className="inline font-semibold text-ink">Not done</dt> <dd className="inline">under 50%</dd>
          </div>
          <p className="pt-1 text-[12px] text-muted">No free text is recorded.</p>
        </dl>
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)_400px] gap-8">
        <div className="space-y-8">
          <Card>
            <CardHeader eyebrow="Overdue" title={overdue.length ? `${overdue.length} check-ins to catch up on` : 'Nothing overdue'} />
            {overdue.length ? (
              <ul className="divide-y divide-line">
                {overdue.map((d) => (
                  <Due key={d.row.iv.id + d.checkIn.due} d={d} />
                ))}
              </ul>
            ) : (
              <p className="px-6 py-5 text-sm text-ink-soft">Every check-in that was due has been recorded. Upcoming check-ins are listed below.</p>
            )}
          </Card>
          <Card>
            <CardHeader eyebrow="Upcoming" title="Next check-ins" />
            <ul className="divide-y divide-line">
              {upcoming.map((d) => (
                <Due key={d.row.iv.id + d.checkIn.due} d={d} />
              ))}
            </ul>
          </Card>
        </div>
        <Card className="self-start">
          <CardHeader eyebrow="History" title="Recently recorded" />
          <ul className="divide-y divide-line">
            {history.map((h) => (
              <li key={h.row.iv.id + h.checkIn.due} className="flex items-center justify-between gap-3 px-6 py-3 text-[13px]">
                <span>
                  <span className="block font-semibold text-ink">
                    {h.row.team.name} · {h.row.typeLabel}
                  </span>
                  <span className="text-muted">Recorded {formatShortDate(h.checkIn.recorded!)}</span>
                </span>
                <span className="flex flex-col items-end gap-1">
                  <span className="text-ink">{h.checkIn.response}</span>
                  {h.late && <Chip tone="caution" icon={<Clock className="h-3 w-3" aria-hidden />}>Late</Chip>}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Container>
  )
}
