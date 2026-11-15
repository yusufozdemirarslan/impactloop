import { useEffect, useRef, useState, type Ref } from 'react'
import { Link } from 'react-router'
import { ChevronDown, ChevronRight, Printer } from 'lucide-react'
import { CHECK_IN_RESPONSES, type CheckInResponse, type CheckInRowDto, type InterventionDetailDto, type TeamBriefDto } from '../../types'
import { api, ApiError, dataChanged } from '../../lib/api'
import { formatDate, resultLine } from '../../lib/format'
import { logLink } from '../../lib/logLink'
import { deviceKind } from '../../lib/metrics'
import { BRIEF_TEXT, MEETING_TEXT, SCENE_TEXT } from '../../../shared/briefing'
import { reviewLinks } from '../../../shared/links'
import { progressNote, type ProgressAction } from '../../../shared/teamNote'
import { useAuth } from '../layout/AuthContext'
import { DueRow, MEANING, type Recorded } from '../checkins/DueRow'
import { CopyNote } from './CopyNote'
import { Button, ButtonLink, Card, Container, moveFocus, PageHeader, Select, TextLink } from './primitives'
import { ErrorState, LoadingState } from './states'
import { useToast } from './Toast'
import { DiscussionQuestions, NextStepCard } from './verdict'

function Crumb({ title }: { title: string }) {
  return (
    <nav aria-label="Breadcrumb" className="no-print pt-8 text-sm text-muted">
      {/* An ordered list, so the trail reads as steps in order (D197, breadcrumbs); the chevron stays decorative. */}
      <ol className="flex items-center gap-1.5">
        <li className="flex">
          <Link to="/interventions" className="inline-flex min-h-6 items-center">
            Interventions
          </Link>
        </li>
        <li className="flex items-center gap-1.5">
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          <span aria-current="page">{title}</span>
        </li>
      </ol>
    </nav>
  )
}

function Notes({ notes }: { notes: string[] }) {
  if (!notes.length) return null
  return (
    <ul className="mb-8 space-y-2">
      {notes.map((n) => (
        <li key={n} className="max-w-xl bg-surface p-4 text-sm text-ink-soft">
          {n}
        </li>
      ))}
    </ul>
  )
}

/**
 * One team's review brief (E1), the printable view of Interventions at ?team=<id>&view=review: built by the rules on the
 * server after the reviewer modes, in the order of Gallup's two review questions, each a section. No totals, shares or
 * comparisons; below the privacy minimum it shows states and dates only, as the server's note says. Print works here only.
 */
export function TeamBrief({ d }: { d: TeamBriefDto }) {
  const [completed, difference] = d.reviewQuestions
  return (
    <Container>
      <Crumb title={`${d.team.name} review brief`} />
      <PageHeader
        eyebrow="Interventions"
        title={`${d.team.name} review brief`}
        description="Built by the rules for one team’s review, in the order of the two review questions."
        actions={
          <>
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden /> Print
            </Button>
            {/* E2: the same brief as a page to record and show in the meeting. */}
            <TextLink to={reviewLinks(d.team.id).meeting}>{SCENE_TEXT.meeting(d.team.name)}</TextLink>
          </>
        }
      />
      <Notes notes={d.notes} />
      <div className="space-y-10 pb-10">
        <section aria-labelledby="brief-completed">
          <h2 id="brief-completed" className="border-b border-ink pb-2 font-serif text-2xl">
            1. &ldquo;{completed}&rdquo;
          </h2>
          {d.completion.length ? (
            <>
              <ul className="divide-y divide-line">
                {d.completion.map((c) => (
                  <li key={c.interventionId} className="py-4 text-sm leading-snug">
                    <Link to={`/interventions/${c.interventionId}`} className="break-words font-semibold">
                      {c.typeLabel} ({c.interventionId})
                    </Link>
                    <p className="mt-1 text-ink">{c.completion}</p>
                    {c.nextDue && <p className="mt-0.5 text-ink-soft">{BRIEF_TEXT.nextDue(formatDate(c.nextDue))}</p>}
                    {c.due.length > 0 && (
                      <>
                        <ul className="mt-1 text-ink-soft">
                          {c.due.map((r) => (
                            <li key={r.id}>
                              Due {formatDate(r.dueDate)}
                              {r.overdue && <span className="font-semibold text-caution"> · overdue</span>}
                            </li>
                          ))}
                        </ul>
                        <TextLink to={c.link} className="no-print mt-1">
                          Record check-ins
                        </TextLink>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              <ProgressNote d={d} />
            </>
          ) : (
            <p className="py-4 text-sm text-ink-soft">No active interventions on {d.team.name}.</p>
          )}
        </section>
        <Results d={d} heading={`2. “${difference}”`} id="brief-difference" />
      </div>
    </Container>
  )
}

/** Section 2 of the brief and of the meeting: each result's line, verdict dates, next step with its links (A2) and FR-14's paragraphs. */
function Results({ d, heading, id, headingRef }: { d: TeamBriefDto; heading: string; id: string; headingRef?: Ref<HTMLHeadingElement> }) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} ref={headingRef} className="border-b border-ink pb-2 font-serif text-2xl">
        {heading}
      </h2>
      {d.results.length ? (
        <ul className="divide-y divide-line">
          {d.results.map((r) => (
            <li key={r.interventionId} className="space-y-4 py-6">
              <div className="text-sm leading-snug">
                <h3 className="font-serif text-xl font-semibold leading-snug">
                  <Link to={`/interventions/${r.interventionId}`} className="break-words">
                    {r.typeLabel} ({r.interventionId})
                  </Link>
                </h3>
                <p className="mt-1 text-ink">{resultLine(r)}</p>
                {r.earliestVerdictDate && <p className="mt-0.5 text-ink-soft">Earliest verdict date: {formatDate(r.earliestVerdictDate)}</p>}
                {r.finalVerdictDate && <p className="mt-0.5 text-ink-soft">Final verdict date: {formatDate(r.finalVerdictDate)}</p>}
              </div>
              <div className="max-w-2xl">
                <NextStepCard
                  a={r}
                  action={
                    r.links.length > 0 && (
                      <div className="flex flex-wrap gap-x-6 gap-y-2">
                        {r.links.map((l) => (
                          <TextLink key={l.kind} to={l.to} state={l.state} className="text-balance">
                            {l.text}
                          </TextLink>
                        ))}
                      </div>
                    )
                  }
                />
              </div>
              {r.discussion && (
                <div className="max-w-2xl">
                  <DiscussionQuestions discussion={r.discussion} reviewQuestions={d.reviewQuestions} notice={d.gallupNotice} />
                </div>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-4 text-sm text-ink-soft">No interventions logged for {d.team.name} yet.</p>
      )}
    </section>
  )
}

/**
 * E5: how the team's active entries are going, to copy for the team: each one's latest recorded answer and next check-in,
 * read from its page's data once opened. Never printed with the brief.
 */
function ProgressNote({ d }: { d: TeamBriefDto }) {
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState<{ text?: string; error?: Error }>({})
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!open) return
    let live = true
    setNote({})
    Promise.all(d.completion.map((c) => api<InterventionDetailDto>(`/interventions/${c.interventionId}`)))
      .then((details) => {
        const actions: ProgressAction[] = details.map(({ intervention: iv, checkIns }) => ({
          typeLabel: iv.typeLabel,
          owner: iv.owner,
          startDate: iv.startDate,
          nextDue: iv.nextDue,
          recorded: checkIns.flatMap((c) => (c.recordedDate && c.response ? [{ dueDate: c.dueDate, response: c.response }] : [])),
        }))
        if (live) setNote({ text: progressNote(d.team.name, actions) })
      })
      .catch((e: unknown) => live && setNote({ error: e instanceof Error ? e : new Error('The note could not be built. Check your connection and try again.') }))
    return () => {
      live = false
    }
  }, [open, tries, d])
  return (
    <details className="no-print group mt-2 border-t border-line pt-4" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="flex min-h-6 cursor-pointer list-none items-center gap-1 text-sm font-semibold text-brand-strong hover:text-brand-hover active:text-brand-hover [&::-webkit-details-marker]:hidden">
        A progress note for {d.team.name}
        <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="mt-3">
        {note.error ? (
          <ErrorState error={note.error} onRetry={() => setTries((n) => n + 1)} />
        ) : note.text ? (
          <CopyNote label={`Progress note for ${d.team.name}`} text={note.text} />
        ) : (
          <LoadingState label="Building the progress note" className="py-2" />
        )}
      </div>
    </details>
  )
}

/** Replies to POST /api/check-ins/:id and its undo (server/routes/write.ts), as the Check-ins page reads them. */
interface RecordedDto {
  late: boolean
  message: string
}

/**
 * The review meeting (E2), Interventions at ?team=<id>&view=meeting: an ordinary page that records and shows, in the order
 * of the two review questions. 1: each open check-in, one tap each through the Check-ins route, with Undo as on that page.
 * 2: once the team moves on, the results as the brief shows them, and no Undo from then (Section 12). 3: the team's own
 * actions, each logged on its own in the Log form with the team and the focus item the team chose; nothing is marked or
 * suggested (FR-04). Saves are the routes' own, with no Loopy tag.
 */
export function TeamMeeting({ d }: { d: TeamBriefDto }) {
  const { meta, user } = useAuth()
  const toast = useToast()
  const [completed, difference] = d.reviewQuestions
  const [showing, setShowing] = useState(false)
  const second = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (showing) moveFocus(second.current)
  }, [showing])
  const [sending, setSending] = useState<Record<number, CheckInResponse | 'undo'>>({})
  const [recorded, setRecorded] = useState<Record<number, Recorded>>({})
  // Rows answered on this visit keep their place, as on the Check-ins page, while the brief reloads without them.
  const [touched, setTouched] = useState<Record<number, CheckInRowDto>>({})
  const byId = new Map([...Object.values(touched), ...d.completion.flatMap((c) => c.due)].map((r) => [r.id, r]))
  const rows = [...byId.values()].sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id)
  const busy = (row: CheckInRowDto, what: CheckInResponse | 'undo' | null) =>
    setSending(({ [row.id]: _, ...rest }) => (what ? { ...rest, [row.id]: what } : rest))
  const record = async (row: CheckInRowDto, response: CheckInResponse) => {
    busy(row, response)
    try {
      const res = await api<RecordedDto>(`/check-ins/${row.id}`, { body: { response, device: deviceKind() } })
      setTouched((t) => ({ ...t, [row.id]: row }))
      setRecorded((r) => ({ ...r, [row.id]: { response, late: res.late } }))
      toast(res.message)
      dataChanged()
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'The check-in could not be saved. Check your connection and try again.', 'error')
      if (e instanceof ApiError && e.status === 409) dataChanged()
    } finally {
      busy(row, null)
    }
  }
  const undo = async (row: CheckInRowDto) => {
    busy(row, 'undo')
    try {
      const res = await api<{ message: string }>(`/check-ins/${row.id}/undo`, { body: { device: deviceKind() } })
      setRecorded(({ [row.id]: _, ...rest }) => rest)
      toast(res.message)
      dataChanged()
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'The check-in could not be undone. Check your connection and try again.', 'error')
      if (e instanceof ApiError && e.status === 409) {
        setRecorded(({ [row.id]: _, ...rest }) => rest)
        setTouched(({ [row.id]: _, ...rest }) => rest)
        dataChanged()
      }
    } finally {
      busy(row, null)
    }
  }
  const [focus, setFocus] = useState('')
  const items = meta.items.filter((i) => i.id !== 'Q00')
  const title = MEETING_TEXT.title(d.team.name)
  return (
    <Container>
      <Crumb title={title} />
      <PageHeader eyebrow="Interventions" title={title} description={MEETING_TEXT.intro} actions={<TextLink to={reviewLinks(d.team.id).brief}>{SCENE_TEXT.brief(d.team.name)}</TextLink>} />
      <Notes notes={d.notes} />
      <div className="space-y-10 pb-10">
        <section aria-labelledby="meeting-completed">
          <h2 id="meeting-completed" className="border-b border-ink pb-2 font-serif text-2xl">
            1. &ldquo;{completed}&rdquo;
          </h2>
          <dl className="mt-4 space-y-1 text-sm text-ink-soft">
            {CHECK_IN_RESPONSES.map((r) => (
              <div key={r}>
                <dt className="inline font-semibold text-ink">{r}</dt> <dd className="inline">{MEANING[r]}</dd>
              </div>
            ))}
          </dl>
          {rows.length ? (
            <Card className="mt-4">
              <ul className="divide-y divide-line">
                {rows.map((r) => (
                  <DueRow
                    key={r.id}
                    row={r}
                    currentDate={meta.currentDate}
                    sending={sending[r.id]}
                    recorded={recorded[r.id]}
                    highlighted={false}
                    onRecord={(response) => void record(r, response)}
                    onUndo={showing ? undefined : () => void undo(r)}
                  />
                ))}
              </ul>
            </Card>
          ) : (
            <p className="py-4 text-sm text-ink-soft">{MEETING_TEXT.noOpen}</p>
          )}
          {!showing && (
            <Button className="mt-6" onClick={() => setShowing(true)}>
              {MEETING_TEXT.toResults}
            </Button>
          )}
        </section>
        {showing && (
          <>
            <Results d={d} heading={`2. “${difference}”`} id="meeting-difference" headingRef={second} />
            {user.screens.includes('log') && (
              <section aria-labelledby="meeting-actions">
                <h2 id="meeting-actions" className="border-b border-ink pb-2 font-serif text-2xl">
                  {MEETING_TEXT.actions}
                </h2>
                <p className="mt-4 max-w-xl text-pretty text-sm text-ink-soft">{MEETING_TEXT.actionsIntro}</p>
                <div className="mt-4 flex max-w-xl flex-col gap-4 sm:flex-row sm:items-end">
                  <Select label="Focus item" value={focus} onChange={setFocus} options={[{ value: '', label: 'Choose a focus item' }, ...items.map((i) => ({ value: i.id, label: `${i.id} ${i.name}` }))]} className="sm:flex-1" />
                  <ButtonLink to={logLink({ team: d.team.id, focus: focus || undefined })} variant="secondary">
                    {MEETING_TEXT.log(d.team.name)}
                  </ButtonLink>
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </Container>
  )
}

