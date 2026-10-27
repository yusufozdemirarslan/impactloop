import { useState } from 'react'
import { Link } from 'react-router'
import { Clock, Loader2 } from 'lucide-react'
import { daysBetween } from '../../shared/dates'
import { CHECK_IN_RESPONSES, LATE_DAYS, type CheckInResponse, type CheckInRowDto, type CheckInsDto } from '../types'
import { api, ApiError, useApi } from '../lib/api'
import { formatDate, formatShortDate, plural } from '../lib/format'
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

/** The History card lists the most recently recorded check-ins. */
const HISTORY_ROWS = 14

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
  const overdue = due.filter((c) => c.overdue)
  const upcoming = due.filter((c) => !c.overdue)
  const started = data.history.length > 0 || overdue.length > 0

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

  const dueRow = (c: CheckInRowDto) => <DueRow key={c.id} row={c} currentDate={data.currentDate} sending={pending[c.id]} onRecord={(r) => record(c, r)} />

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
        <dl className="space-y-2 text-[13px] text-ink-soft">
          {CHECK_IN_RESPONSES.map((r) => (
            <div key={r}>
              <dt className="inline font-semibold text-ink">{r}</dt> <dd className="inline">{MEANING[r]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-10 grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_320px] xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="space-y-8">
          <Card>
            <CardHeader eyebrow="Overdue" title={overdue.length ? `${plural(overdue.length, 'check-in')} to catch up on` : 'Nothing overdue'} />
            {overdue.length ? (
              <ul className="divide-y divide-line">{overdue.map(dueRow)}</ul>
            ) : (
              <p className="px-6 py-5 text-sm text-ink-soft">
                {started ? 'Every check-in past its due date has been recorded.' : 'No check-ins have come due yet.'}
                {upcoming.length > 0 && ' Upcoming check-ins are listed below.'}
              </p>
            )}
          </Card>
          <Card>
            <CardHeader eyebrow="Upcoming" title="Next check-ins" />
            {upcoming.length ? (
              <ul className="divide-y divide-line">{upcoming.map(dueRow)}</ul>
            ) : (
              <div className="p-5 sm:p-6">
                <EmptyState
                  title="No check-ins due in the next two weeks"
                  text={
                    started
                      ? 'Check-ins appear here two weeks before their due date.'
                      : 'Check-ins start once an intervention is logged, and appear here two weeks before their due date.'
                  }
                  action={
                    started ? (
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
              </div>
            )}
          </Card>
        </div>
        <History rows={data.history} />
      </div>
    </Container>
  )
}

function DueRow({ row, currentDate, sending, onRecord }: { row: CheckInRowDto; currentDate: string; sending?: CheckInResponse; onRecord: (response: CheckInResponse) => void }) {
  const { intervention: iv } = row
  const busy = sending !== undefined
  return (
    <li className="flex flex-col gap-4 px-6 py-5 md:flex-row md:items-center md:justify-between md:gap-6">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Link to={`/interventions/${iv.id}`} className="text-[15px] font-semibold">
            {iv.typeLabel}
          </Link>
          <span className="text-sm text-ink-soft">· {iv.teamName}</span>
          {row.overdue && <Chip tone="caution">{plural(daysBetween(row.dueDate, currentDate), 'day')} overdue</Chip>}
        </p>
        <p className="mt-1 text-[13px] text-ink-soft">Due {formatDate(row.dueDate)}</p>
      </div>
      <div role="group" aria-label={`Record the check-in for ${iv.typeLabel}, ${iv.teamName}`} aria-busy={busy} className="grid grid-cols-2 gap-2 md:flex md:shrink-0">
        {CHECK_IN_RESPONSES.map((r, i) => (
          <Button
            key={r}
            variant={i === 0 ? 'primary' : 'secondary'}
            disabled={busy}
            onClick={() => onRecord(r)}
            className={cx(i === 0 && 'col-span-2', 'md:h-8 md:px-3 md:text-[13px]')}
          >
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
    <Card>
      <CardHeader eyebrow="History" title="Recently recorded" />
      {rows.length ? (
        <>
          <ul className="divide-y divide-line">
            {rows.slice(0, HISTORY_ROWS).map((h) => (
              <li key={h.id}>
                <Link to={`/interventions/${h.intervention.id}`} className="flex items-center justify-between gap-3 px-6 py-3 text-[13px] text-ink no-underline hover:bg-surface-raised hover:no-underline">
                  <span className="min-w-0">
                    <span className="block font-semibold text-ink">
                      {h.intervention.teamName} · {h.intervention.typeLabel}
                    </span>
                    <span className="text-muted">
                      Due {formatShortDate(h.dueDate)}
                      {h.recordedDate && ` · recorded ${formatShortDate(h.recordedDate)}`}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <span className="text-ink">{h.response}</span>
                    {h.late && (
                      <Chip tone="caution" icon={<Clock className="h-3 w-3" aria-hidden />}>
                        Late
                      </Chip>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {rows.length > HISTORY_ROWS && (
            <p className="border-t border-line px-6 py-3 text-[12px] text-muted">
              The {HISTORY_ROWS} most recent of {rows.length}. Each intervention's page lists all of its check-ins.
            </p>
          )}
        </>
      ) : (
        <div className="p-5 sm:p-6">
          <EmptyState title="Nothing recorded yet" text="No check-ins have been recorded for your teams. Record one when it is due and it appears here." />
        </div>
      )}
    </Card>
  )
}
