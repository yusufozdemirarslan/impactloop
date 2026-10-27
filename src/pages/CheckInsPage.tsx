import { useState } from 'react'
import { Link } from 'react-router'
import { ChevronDown, Clock, Loader2 } from 'lucide-react'
import { CHECK_IN_RESPONSES, LATE_DAYS, type CheckInResponse, type CheckInRowDto, type CheckInsDto } from '../types'
import { api, ApiError, useApi } from '../lib/api'
import { formatDate, formatShortDate } from '../lib/format'
import { Button, ButtonLink, Card, CardHeader, Chip, Container, cx, Eyebrow, PageHeader } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'

/** Reply to POST /api/check-ins/:id (server/routes/write.ts); not yet in shared/api.ts. */
interface RecordedDto {
  recordedDate: string
  late: boolean
  message: string
}

/** What each one-tap answer means (PRD FR-03). */
const MEANING: Record<CheckInResponse, string> = {
  'Done as planned': '80% or more of the plan',
  'Partly done': '50% to 79%',
  'Not done': 'under 50%',
}

export default function CheckInsPage() {
  const state = useApi<CheckInsDto>('/check-ins')
  return (
    <>
      <Container>
        <PageHeader
          eyebrow="Check-ins"
          title="Did we do what we said we would?"
          description={`One tap per check-in. Up to ${LATE_DAYS} days late still counts as on time; later check-ins count but are marked late.`}
        />
      </Container>
      <Loadable state={state} label="Loading check-ins">
        {(data) => <CheckIns data={data} reload={state.reload} />}
      </Loadable>
    </>
  )
}

function CheckIns({ data, reload }: { data: CheckInsDto; reload: () => void }) {
  const toast = useToast()
  const [pending, setPending] = useState<Record<number, CheckInResponse>>({})
  const [recorded, setRecorded] = useState<number[]>([])
  const due = data.due.filter((c) => !recorded.includes(c.id))
  const overdue = due.filter((c) => c.overdue).length

  const record = async (row: CheckInRowDto, response: CheckInResponse) => {
    setPending((p) => ({ ...p, [row.id]: response }))
    try {
      const res = await api<RecordedDto>(`/check-ins/${row.id}`, { body: { response } })
      setRecorded((ids) => [...ids, row.id])
      toast(res.message)
      reload()
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'The check-in could not be saved. Check your connection and try again.', 'error')
      if (e instanceof ApiError && e.status === 409) reload()
    } finally {
      setPending((p) => {
        const next = { ...p }
        delete next[row.id]
        return next
      })
    }
  }

  return (
    <Container>
      <section aria-label="Review questions" className="grid grid-cols-1 gap-5 rounded-sm bg-surface px-5 py-5 sm:px-8 sm:py-6 md:grid-cols-3 md:gap-6">
        <div className="md:col-span-2">
          <Eyebrow className="mb-2">The two review questions</Eyebrow>
          <ol className="space-y-1 font-serif text-[18px] italic leading-snug text-ink sm:text-[20px]">
            {data.reviewQuestions.map((q, i) => (
              <li key={q}>
                {i + 1}. &ldquo;{q}&rdquo;
              </li>
            ))}
          </ol>
        </div>
        <dl className="space-y-1.5 text-[13px] text-ink-soft">
          {CHECK_IN_RESPONSES.map((r) => (
            <div key={r}>
              <dt className="inline font-semibold text-ink">{r}</dt> <dd className="inline">{MEANING[r]}</dd>
            </div>
          ))}
        </dl>
      </section>

      {due.length ? (
        <Card className="mt-10">
          <CardHeader
            eyebrow="Due"
            title={due.length === 1 ? '1 check-in to record' : `${due.length} check-ins to record`}
            action={overdue > 0 ? <Chip tone="caution">{overdue} overdue</Chip> : undefined}
          />
          <ul className="divide-y divide-line">
            {due.map((c) => (
              <DueRow key={c.id} row={c} sending={pending[c.id]} onRecord={(r) => record(c, r)} />
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState
          className="mt-10"
          title="No check-ins due in the next two weeks"
          text={
            data.history.length
              ? 'Everything that was due has been recorded. Check-ins appear here two weeks before their due date.'
              : 'Check-ins start once an intervention is logged, and appear here two weeks before their due date.'
          }
          action={
            data.history.length ? (
              <ButtonLink to="/interventions" variant="secondary" size="sm">
                See interventions
              </ButtonLink>
            ) : (
              <ButtonLink to="/log" variant="secondary" size="sm">
                Log an intervention
              </ButtonLink>
            )
          }
        />
      )}

      <History rows={data.history} />
    </Container>
  )
}

function DueRow({ row, sending, onRecord }: { row: CheckInRowDto; sending?: CheckInResponse; onRecord: (response: CheckInResponse) => void }) {
  const { intervention: iv } = row
  const busy = sending !== undefined
  return (
    <li className="flex flex-col gap-4 px-5 py-5 sm:px-6 md:flex-row md:items-center md:justify-between md:gap-6">
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <Link to={`/interventions/${iv.id}`} className="text-[15px] font-semibold">
            {iv.typeLabel}
          </Link>
          <span className="text-sm text-ink-soft">· {iv.teamName}</span>
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-ink-soft">
          Due {formatDate(row.dueDate)}
          {row.overdue && <Chip tone="caution">Overdue</Chip>}
        </p>
      </div>
      <div role="group" aria-label={`Record the check-in for ${iv.typeLabel}, ${iv.teamName}`} aria-busy={busy} className="grid grid-cols-2 gap-2 md:flex md:shrink-0">
        {CHECK_IN_RESPONSES.map((r, i) => (
          <Button key={r} variant={i === 0 ? 'primary' : 'secondary'} disabled={busy} onClick={() => onRecord(r)} className={cx(i === 0 && 'col-span-2')}>
            {sending === r && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            {r}
          </Button>
        ))}
      </div>
    </li>
  )
}

function History({ rows }: { rows: CheckInRowDto[] }) {
  return (
    <details className="group mt-10 rounded-sm border border-line bg-canvas">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="eyebrow mb-1 block">History</span>
          <h2 className="font-serif text-[20px] leading-tight text-ink">
            Recently recorded <span className="tabular text-muted">{rows.length}</span>
          </h2>
        </span>
        <ChevronDown className="h-5 w-5 shrink-0 text-muted transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      {rows.length ? (
        <div className="overflow-x-auto border-t border-line">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="border-b border-line text-[12px] uppercase tracking-[0.06em] text-muted">
              <tr>
                <th scope="col" className="px-6 py-3 font-semibold">
                  Intervention
                </th>
                <th scope="col" className="px-3 py-3 font-semibold">
                  Team
                </th>
                <th scope="col" className="px-3 py-3 font-semibold">
                  Due
                </th>
                <th scope="col" className="px-3 py-3 font-semibold">
                  Recorded
                </th>
                <th scope="col" className="px-6 py-3 font-semibold">
                  Response
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map((h) => (
                <tr key={h.id} className="align-top">
                  <td className="px-6 py-3">
                    <Link to={`/interventions/${h.intervention.id}`} className="font-semibold">
                      {h.intervention.typeLabel}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-ink-soft">{h.intervention.teamName}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-ink-soft">{formatShortDate(h.dueDate)}</td>
                  <td className="px-3 py-3 text-ink-soft">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="whitespace-nowrap">{h.recordedDate ? formatShortDate(h.recordedDate) : '—'}</span>
                      {h.late && (
                        <Chip tone="caution" icon={<Clock className="h-3 w-3" aria-hidden />}>
                          Late
                        </Chip>
                      )}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-6 py-3 text-ink">{h.response}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="border-t border-line p-5 sm:p-6">
          <EmptyState title="Nothing recorded yet" text="No check-ins have been recorded for your teams. Record one above when it is due and it appears here." />
        </div>
      )}
    </details>
  )
}
