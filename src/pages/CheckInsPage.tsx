import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { CheckCircle2, ChevronDown, Loader2 } from 'lucide-react'
import { daysBetween } from '../../shared/dates'
import { CHECK_IN_RESPONSES, LATE_DAYS, type CheckInResponse, type CheckInRowDto, type CheckInsDto } from '../types'
import { api, ApiError, useApi } from '../lib/api'
import { formatDate, formatShortDate, plural } from '../lib/format'
import { deviceKind } from '../lib/metrics'
import { Button, ButtonLink, Card, CardHeader, Chip, Container, cx, PageHeader } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'

/** Replies to POST /api/check-ins/:id and /api/check-ins/:id/undo (server/routes/write.ts); not yet in shared/api.ts. */
interface RecordedDto {
  recordedDate: string
  late: boolean
  message: string
}
interface UndoneDto {
  message: string
}

/** A check-in recorded on this visit: its row stays in place with Undo until the page is left (R-02). */
interface Recorded {
  response: CheckInResponse
  late: boolean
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
  const [pending, setPending] = useState<Record<number, CheckInResponse | 'undo'>>({})
  const [recorded, setRecorded] = useState<Record<number, Recorded>>({})
  // Rows answered or undone on this visit keep their place (due date order), so the answer and Undo show where the
  // tap was and focus can follow, even while the list reloads; the server's own copy wins once it has one.
  const [touched, setTouched] = useState<Record<number, CheckInRowDto>>({})
  const byId = new Map<number, CheckInRowDto>([...Object.values(touched), ...data.due].map((c) => [c.id, c]))
  const rows = [...byId.values()].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id)
  const overdue = rows.filter((c) => c.overdue)
  const upcoming = rows.filter((c) => !c.overdue)
  const overdueLeft = overdue.filter((c) => !recorded[c.id]).length
  const started = data.history.length > 0 || overdue.length > 0

  // A Needs attention row on Home opens this page at its intervention's check-ins (R-03): they are marked, and the first takes focus.
  const [params] = useSearchParams()
  const marked = params.get('intervention')
  const isMarked = (c: CheckInRowDto) => c.intervention.id === marked
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const first = list.current?.querySelector<HTMLElement>('li[data-highlight] a')
    if (!first) return
    first.focus({ preventScroll: true })
    first.scrollIntoView({ block: 'center' })
    // Only on arrival: reloads after recording keep focus where the user is.
  }, [marked])

  const busyWith = (row: CheckInRowDto, what: CheckInResponse | 'undo' | null) =>
    setPending((p) => {
      const next = { ...p }
      if (what) next[row.id] = what
      else delete next[row.id]
      return next
    })

  const record = async (row: CheckInRowDto, response: CheckInResponse) => {
    busyWith(row, response)
    try {
      // The device only feeds the success metrics (R-11).
      const res = await api<RecordedDto>(`/check-ins/${row.id}`, { body: { response, device: deviceKind() } })
      setTouched((t) => ({ ...t, [row.id]: row }))
      setRecorded((r) => ({ ...r, [row.id]: { response, late: res.late } }))
      toast(res.message)
      reload()
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'The check-in could not be saved. Check your connection and try again.', 'error')
      if (e instanceof ApiError && e.status === 409) reload()
    } finally {
      busyWith(row, null)
    }
  }

  const undo = async (row: CheckInRowDto) => {
    busyWith(row, 'undo')
    const forget = () =>
      setRecorded((r) => {
        const next = { ...r }
        delete next[row.id]
        return next
      })
    try {
      const res = await api<UndoneDto>(`/check-ins/${row.id}/undo`, { body: { device: deviceKind() } })
      forget()
      toast(res.message)
      reload()
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'The check-in could not be undone. Check your connection and try again.', 'error')
      // Someone else already changed it: show the check-in as the server now has it.
      if (e instanceof ApiError && e.status === 409) {
        forget()
        setTouched((t) => {
          const next = { ...t }
          delete next[row.id]
          return next
        })
        reload()
      }
    } finally {
      busyWith(row, null)
    }
  }

  const dueRow = (c: CheckInRowDto) => (
    <DueRow key={c.id} row={c} currentDate={data.currentDate} sending={pending[c.id]} recorded={recorded[c.id]} highlighted={isMarked(c)} onRecord={(r) => record(c, r)} onUndo={() => undo(c)} />
  )

  return (
    <Container>
      {/* The band's text starts where the cards' text does (24 px in); from xl its answer list starts where the History
          card's text does: the page's 400 px column less this band's and that card's 24 px insets (352 px). */}
      <section aria-label="Review questions" className="grid grid-cols-1 gap-5 bg-surface px-6 py-5 sm:py-6 md:grid-cols-3 md:gap-6 xl:grid-cols-[minmax(0,1fr)_352px] xl:gap-x-8">
        <div className="md:col-span-2 xl:col-span-1">
          <p className="mb-2 text-xs font-semibold text-muted">The two review questions</p>
          <ol className="space-y-1 font-serif text-lg italic leading-snug text-ink sm:text-xl">
            {data.reviewQuestions.map((q, i) => (
              <li key={q}>
                {i + 1}. &ldquo;{q}&rdquo;
              </li>
            ))}
          </ol>
        </div>
        <dl className="space-y-2 text-sm text-ink-soft">
          {CHECK_IN_RESPONSES.map((r) => (
            <div key={r}>
              <dt className="inline font-semibold text-ink">{r}</dt> <dd className="inline whitespace-nowrap">{MEANING[r]}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mt-8 grid grid-cols-1 items-start gap-8 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div ref={list} className="space-y-8">
          <Card>
            <CardHeader eyebrow="Overdue" title={overdueLeft ? `${plural(overdueLeft, 'check-in')} to catch up on` : 'Nothing overdue'} />
            {overdue.length ? (
              <ul className="divide-y divide-line">{overdue.map(dueRow)}</ul>
            ) : (
              <p className="px-6 py-5 text-sm text-ink-soft">
                {started ? 'Every check-in past its due date has been recorded.' : 'No check-ins have come due yet.'}
                {upcoming.length > 0 && ' Upcoming check-ins are listed below.'}
              </p>
            )}
          </Card>
          {/* Overdue work leads: while any is left, the upcoming list waits under its count (R-02). The heading sits outside
              the summary, whose content is read as one button, so heading navigation still finds the list. */}
          <h2 className="sr-only">Next check-ins</h2>
          <details open={overdueLeft === 0 || upcoming.some(isMarked)} className="group border border-line bg-canvas">
            <summary className="flex cursor-pointer list-none items-start justify-between gap-4 px-6 py-4 transition-colors hover:bg-surface active:bg-surface max-sm:relative [&::-webkit-details-marker]:hidden">
              <span className="min-w-0">
                {/* On a phone the toggle sits in the corner beside this line only, as on Home, so the text takes the full width. */}
                <span className="mb-1 block text-xs font-semibold text-muted max-sm:pr-20">Upcoming</span>
                <span className="block font-serif text-xl font-semibold leading-tight text-ink">Next check-ins</span>
                <span className="mt-1 block text-pretty text-sm text-muted">{upcoming.length ? `${plural(upcoming.length, 'check-in')} due in the next two weeks` : 'None due in the next two weeks'}</span>
              </span>
              {/* The chevron turns as Home's does, so the two disclosures read alike. */}
              <span className="mt-1 inline-flex shrink-0 items-center gap-1 text-2xs font-medium uppercase tracking-kicker text-brand-strong max-sm:absolute max-sm:right-6 max-sm:top-4">
                <span className="group-open:hidden">Show</span>
                <span className="hidden group-open:inline">Hide</span>
                <ChevronDown className="h-4 w-4 group-open:rotate-180" aria-hidden />
              </span>
            </summary>
            <div className="border-t border-line">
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
                          Log intervention
                        </ButtonLink>
                      )
                    }
                  />
                </div>
              )}
            </div>
          </details>
        </div>
        <History rows={data.history} total={data.historyTotal} />
      </div>
    </Container>
  )
}

function DueRow({
  row,
  currentDate,
  sending,
  recorded,
  highlighted,
  onRecord,
  onUndo,
}: {
  row: CheckInRowDto
  currentDate: string
  sending?: CheckInResponse | 'undo'
  recorded?: Recorded
  highlighted: boolean
  onRecord: (response: CheckInResponse) => void
  onUndo: () => void
}) {
  const { intervention: iv } = row
  const busy = sending !== undefined
  // The tapped control disappears, so focus moves to its replacement instead of falling to the page: Undo after
  // an answer, the answers group (not an answer, which one key press would record) after Undo.
  const undoRef = useRef<HTMLButtonElement>(null)
  const answersRef = useRef<HTMLDivElement>(null)
  const shown = useRef(!!recorded)
  useEffect(() => {
    if (shown.current === !!recorded) return
    shown.current = !!recorded
    if (recorded) undoRef.current?.focus()
    else answersRef.current?.focus()
  }, [recorded])
  return (
    <li
      data-highlight={highlighted || undefined}
      aria-current={highlighted || undefined}
      // A marked row gets the brand bar used for next steps; the tint alone is too faint to find.
      className={cx('flex flex-col gap-4 py-5 md:flex-row md:items-center md:justify-between md:gap-6', highlighted ? 'border-l-3 border-l-brand bg-brand-tint pl-5.25 pr-6' : 'px-6')}
    >
      <div className="min-w-0">
        {/* The overdue count always takes its own line, so every row has the same shape. */}
        <p className="grid grid-cols-[auto_1fr] items-baseline gap-x-1 gap-y-1">
          <Link to={`/interventions/${iv.id}`} className="min-w-0 break-words text-base font-semibold">
            {iv.typeLabel}
          </Link>
          {/* On one line: where the name wraps on a narrow phone, the team keeps its own width beside it (E2E-10). */}
          <span className="whitespace-nowrap text-sm text-ink-soft">· {iv.teamName}</span>
          {row.overdue && !recorded && (
            <Chip tone="caution" className="col-span-2 justify-self-start">
              {plural(daysBetween(row.dueDate, currentDate), 'day')} overdue
            </Chip>
          )}
        </p>
        <p className="mt-1 text-sm text-ink-soft">Due {formatDate(row.dueDate)}</p>
      </div>
      {recorded ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 md:shrink-0 md:justify-end">
          <p className="inline-flex items-center gap-1.5 text-sm text-ink">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-brand-strong" aria-hidden />
            Recorded: <span className="font-semibold">{recorded.response}</span>
          </p>
          {recorded.late && (
            <Chip tone="caution">
              Late
            </Chip>
          )}
          <Button ref={undoRef} variant="ghost" size="sm" disabled={busy} onClick={onUndo} aria-label={`Undo the check-in due ${formatDate(row.dueDate)} for ${iv.typeLabel}, ${iv.teamName}`}>
            {sending === 'undo' && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Undo
          </Button>
        </div>
      ) : (
        // The three answers look alike, so none is nudged (R-02); phones show them side by side, wrapping long labels.
        <div
          ref={answersRef}
          tabIndex={-1}
          role="group"
          // One intervention can have several check-ins due, so each name carries its due date.
          aria-label={`Record the check-in due ${formatDate(row.dueDate)} for ${iv.typeLabel}, ${iv.teamName}`}
          aria-busy={busy}
          className="grid grid-cols-3 gap-2 outline-offset-4 md:flex md:shrink-0"
        >
          {CHECK_IN_RESPONSES.map((r) => (
            <Button
              key={r}
              variant="secondary"
              disabled={busy}
              onClick={() => onRecord(r)}
              className="max-md:h-auto max-md:min-h-11 max-md:whitespace-normal max-md:px-2 max-md:leading-tight md:h-8 md:px-3"
            >
              {sending === r && <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />}
              {r}
            </Button>
          ))}
        </div>
      )}
    </li>
  )
}

/** `total`: every check-in recorded on the user's teams, of which the server sends only the newest 40 (log-2). */
function History({ rows, total }: { rows: CheckInRowDto[]; total: number }) {
  return (
    <Card>
      <CardHeader eyebrow="History" title="Recently recorded" />
      {rows.length ? (
        <>
          <ul className="divide-y divide-line">
            {rows.slice(0, HISTORY_ROWS).map((h) => (
              <li key={h.id}>
                <Link to={`/interventions/${h.intervention.id}`} className="flex items-center justify-between gap-3 px-6 py-3 text-sm text-ink no-underline hover:bg-surface hover:no-underline active:bg-surface max-sm:flex-col max-sm:items-start max-sm:gap-1">
                  <span className="min-w-0">
                    <span className="block text-balance font-semibold text-ink">
                      {h.intervention.teamName} · {h.intervention.typeLabel}
                    </span>
                    <span className="block text-xs text-muted">
                      <span className="whitespace-nowrap">Due {formatShortDate(h.dueDate)}</span>
                      {h.recordedDate && (
                        <>
                          {' '}
                          <span className="whitespace-nowrap">· recorded {formatShortDate(h.recordedDate)}</span>
                        </>
                      )}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1 max-sm:flex-row max-sm:items-center max-sm:gap-2">
                    <span className="text-ink">{h.response}</span>
                    {h.late && (
                      <Chip tone="caution">
                        Late
                      </Chip>
                    )}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {total > HISTORY_ROWS && (
            <p className="text-balance border-t border-line px-6 py-3 text-xs text-muted">
              The {HISTORY_ROWS} most recent of {total}. Each intervention’s page lists all of its check-ins.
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
