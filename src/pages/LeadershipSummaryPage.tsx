// Leadership summary (FR-12). Every figure comes from the fixed rules on the server. HR business
// partners request a draft, edit only its connecting wording (rechecked on save) and approve it,
// which freezes it for leaders. Leaders read approved summaries only.
import { Fragment, useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { AlertCircle, CheckCircle2, Download, FilePlus2, PenLine, Printer } from 'lucide-react'
import type { Confidence, SummariesDto, SummaryDto, Wording } from '../types'
import { outcomeDef, VERDICT_LABELS } from '../types'
import { api, ApiError, useApi } from '../lib/api'
import { andList, formatChange, formatDate, pct, shortDay } from '../lib/format'
import { useUnsavedChanges } from '../lib/unsaved'
import { COUNT_LABEL, summaryVersion } from '../../shared/summaries'
import { useAuth } from '../components/layout/AuthContext'
import { ReportTabs } from '../components/layout/ReportTabs'
import { Button, ButtonLink, Chip, Container, cx, Eyebrow, linkButtonClass, PageHeader, ScrollRegion, Select, useFocusHandoff, type ChipTone } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { useToast } from '../components/ui/Toast'
import { TrendChart, VerdictBars } from '../components/charts/charts'

type Facts = SummaryDto['facts']
type TypeFacts = Facts['byType'][number]
type Part = keyof Wording

const PARTS: Part[] = ['intro', 'results', 'caveats', 'closing']
/** The server prefixes each wording problem with the part's name, for example "Intro: ...". */
const partName = (p: Part) => `${p.charAt(0).toUpperCase()}${p.slice(1)}`
const MAX_WORDS = 90

const RECOMMENDATION_TONE: Record<string, ChipTone> = {
  'Consider expanding': 'brand',
  'Keep testing': 'neutral',
  'Review or retire': 'caution',
}

const CONFIDENCE_ORDER: Confidence[] = ['High', 'Moderate', 'Low']

/** The secondary Button's look, for the download link beside Print. */
const LINK_BUTTON = linkButtonClass('secondary', 'md')

const day = (iso: string | null) => (iso ? formatDate(iso.slice(0, 10)) : '')
const countWords = (t: string) => t.split(/\s+/).filter(Boolean).length
const capitalize = (t: string) => `${t.charAt(0).toUpperCase()}${t.slice(1)}`
const errorText = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback)
const problemsOf = (e: unknown): string[] => (e instanceof ApiError && Array.isArray(e.body.problems) ? e.body.problems.filter((p): p is string => typeof p === 'string') : [])

export default function LeadershipSummaryPage() {
  const state = useApi<SummariesDto>('/summaries', { live: true })
  return (
    <>
      {/* Above the loading state too, so the tabs stay put while the summaries load. */}
      <ReportTabs />
      <Loadable state={state} skeleton label="Loading leadership summaries">
        {(data) => <Summaries data={data} reload={state.reload} />}
      </Loadable>
    </>
  )
}

function Summaries({ data, reload }: { data: SummariesDto; reload: () => void }) {
  const { user } = useAuth()
  const isHrbp = user.role === 'hrbp'
  // G4: Loopy's Open the draft names the draft in router state, and an approval notice names its summary in ?summary=
  // (D193); either is read once, and one this list does not hold opens the newest, as ever.
  const { state: linkState, pathname, key, search } = useLocation()
  const navigate = useNavigate()
  const opened = (linkState as { summary?: unknown } | null)?.summary ?? (Number(new URLSearchParams(search).get('summary')) || undefined)
  const [selectedId, setSelectedId] = useState<number | null>(() => data.summaries.find((x) => x.id === opened)?.id ?? null)
  useEffect(() => {
    if (opened !== undefined) void navigate(pathname, { replace: true, state: null, preventScrollReset: true })
  }, [key])
  // The summary last chosen with the Summary select. Each summary draws its own view, the select with it, so the select of
  // the summary just chosen takes focus as it appears (A11Y-01).
  const [chosenId, setChosenId] = useState<number | null>(null)
  const [requesting, setRequesting] = useState(false)
  // A link that names a summary while this page is already open (Loopy's window beside it) opens it too, as MenuPage takes
  // its link's option; the page's own clearing of that state leaves the choice as it is (client-2).
  const [seen, setSeen] = useState(key)
  if (key !== seen) {
    setSeen(key)
    const named = data.summaries.find((x) => x.id === opened)
    if (named) {
      setSelectedId(named.id)
      setChosenId(null)
      setRequesting(false)
    }
  }
  // The request form's Quarter takes focus when New summary opens the form, not when choosing another summary draws the
  // open form afresh with that summary's view: the Summary select keeps focus then (D131).
  const [quarterFocus, setQuarterFocus] = useState(false)
  const current = data.summaries.find((x) => x.id === selectedId) ?? data.summaries[0]
  const newSummary = useRef<HTMLButtonElement>(null)
  // A requested summary shows once the list reloads, so its request counts as open until then.
  const pending = selectedId !== null && !data.summaries.some((x) => x.id === selectedId)
  // New summary gives way to the request form, whose Quarter takes focus; New summary gets it back on Cancel, or once the
  // requested summary shows.
  useFocusHandoff(requesting || pending, { onClose: newSummary })
  // While reviewers pause verdicts, summaries wait, as in Ask: their figures and wording give verdict counts (govern-1). A
  // summary that was open when the pause began (a save or an approval refused, which loads the list again) gives focus to
  // the note that takes its place.
  const pausedNote = useRef<HTMLDivElement>(null)
  useFocusHandoff(!data.paused, { onClose: () => pausedNote.current?.querySelector('p') })

  const onCreated = (x: SummaryDto) => {
    setSelectedId(x.id)
    setRequesting(false)
    reload()
  }

  if (data.paused || !current) {
    return (
      <Container>
        <PageHeader
          eyebrow="Leadership summary"
          title="What was tried and what followed"
          description={
            isHrbp ? 'One page per quarter on your units: you check the wording, then approve it for leaders.' : 'One page per quarter, approved by an HR business partner.'
          }
        />
        {data.paused ? (
          <div ref={pausedNote}>
            <EmptyState
              title="Verdicts are paused by reviewers"
              text="Reviewers have paused verdicts, so leadership summaries wait until they resume."
              action={
                isHrbp ? undefined : (
                  <ButtonLink to={user.home} variant="secondary" size="sm">
                    Open the unit dashboard
                  </ButtonLink>
                )
              }
            />
          </div>
        ) : isHrbp ? (
          <EmptyState
            title="No summary requested yet"
            text="Choose a quarter; ImpactLoop fills in every figure and drafts the wording for you to check."
            action={<RequestForm quarters={data.quarters} onCreated={onCreated} onRefused={reload} />}
          />
        ) : (
          <EmptyState
            title="No approved summary yet"
            text="You get a notice when an HR business partner approves one."
            action={
              <ButtonLink to={user.home} variant="secondary" size="sm">
                Open the unit dashboard
              </ButtonLink>
            }
          />
        )}
      </Container>
    )
  }

  const sameUnits = data.summaries.every((x) => x.units.join() === data.summaries[0].units.join())
  const plainLabel = (x: SummaryDto) =>
    [x.quarterLabel, sameUnits ? null : andList(x.units), x.status === 'Approved' ? `approved ${shortDay(x.approvedAt)}` : `draft, ${shortDay(x.createdAt)}`]
      .filter(Boolean)
      .join(' · ')
  // Summaries that would read alike (one quarter and units, approved or requested on the same day) are versions of one
  // summary, numbered in the order they were requested, so each option says which one it is, as its sheet and download
  // do (B10).
  const optionLabel = (x: SummaryDto) => {
    const version = summaryVersion(x, data.summaries)
    return version ? `${plainLabel(x)} · ${version}` : plainLabel(x)
  }

  const left = (
    <>
      {data.summaries.length > 1 && (
        <Select
          label="Summary"
          value={String(current.id)}
          onChange={(v) => {
            setChosenId(Number(v))
            setSelectedId(Number(v))
            setQuarterFocus(false)
          }}
          options={data.summaries.map((x) => ({ value: String(x.id), label: optionLabel(x) }))}
          autoFocus={chosenId === current.id}
          className="w-full max-w-full sm:w-auto"
        />
      )}
      {isHrbp && !requesting && (
        <Button
          ref={newSummary}
          variant="secondary"
          onClick={() => {
            setRequesting(true)
            setQuarterFocus(true)
          }}
        >
          <FilePlus2 className="h-4 w-4" aria-hidden /> New summary
        </Button>
      )}
    </>
  )

  const extra = requesting ? (
    <div className="no-print mb-6 max-w-240 bg-surface p-5">
      <p className="text-sm font-semibold text-ink">Request a summary</p>
      <div className="mt-4">
        <RequestForm quarters={data.quarters} onCreated={onCreated} onRefused={reload} onCancel={() => setRequesting(false)} autoFocus={quarterFocus} />
      </div>
    </div>
  ) : null

  return (
    // The printed page's own margins (global.css) replace the screen's.
    <Container className="pt-10 print:p-0">
      <SummaryView key={current.id} summary={current} summaries={data.summaries} canManage={isHrbp} left={left} extra={extra} onChanged={reload} />
    </Container>
  )
}

/**
 * autoFocus: the form has just opened from New summary, so its Quarter takes focus. onRefused: a request refused while
 * reviewers pause verdicts loads the list again, into the paused note (govern-1, client-b-2).
 */
function RequestForm({ quarters, onCreated, onRefused, onCancel, autoFocus = false }: { quarters: SummariesDto['quarters']; onCreated: (s: SummaryDto) => void; onRefused: () => void; onCancel?: () => void; autoFocus?: boolean }) {
  const toast = useToast()
  const [quarterId, setQuarterId] = useState(quarters[0]?.id ?? '')
  const [busy, setBusy] = useState(false)
  const request = useRef<HTMLButtonElement>(null)
  // A request that fails keeps the form, and focus that fell to the page while it was busy goes back to Request summary.
  useFocusHandoff(true, { busy, onFail: request })
  if (!quarters.length) return <p className="text-sm text-ink-soft">No quarter’s data has arrived yet, so there is nothing to summarize.</p>
  const submit = async () => {
    setBusy(true)
    try {
      const s = await api<SummaryDto>('/summaries', { body: { quarterId } })
      toast(`The ${s.quarterLabel} draft is ready to check.`)
      onCreated(s)
    } catch (e) {
      toast(errorText(e, 'The summary could not be requested. Try again.'), 'error')
      // The server refuses a request only while reviewers pause verdicts (client-b-2).
      if (e instanceof ApiError && e.status === 409) onRefused()
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Select label="Quarter" value={quarterId} onChange={setQuarterId} options={quarters.map((q) => ({ value: q.id, label: q.label }))} className="w-40" autoFocus={autoFocus} />
      <Button ref={request} onClick={submit} disabled={busy || !quarterId}>
        {busy ? 'Drafting…' : 'Request summary'}
      </Button>
      {onCancel && (
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      )}
    </div>
  )
}

/** summaries: every summary the reader can see, which numbers this one's version as the Summary list does (B10). */
function SummaryView({ summary, summaries, canManage, left, extra, onChanged }: { summary: SummaryDto; summaries: SummaryDto[]; canManage: boolean; left: ReactNode; extra: ReactNode; onChanged: () => void }) {
  const toast = useToast()
  // Show the server's response right away after an edit or approval, then the reloaded list.
  const [s, setS] = useState(summary)
  const [shown, setShown] = useState(summary)
  if (summary !== shown) {
    setShown(summary)
    setS(summary)
  }
  // Read from the summary as shown, so an approval just made is numbered among the approved ones at once.
  const version = summaryVersion(s, summaries)
  const [draft, setDraft] = useState<Wording | null>(null)
  // Wording edited and not yet saved asks before the page changes (UX-03).
  useUnsavedChanges(draft !== null && PARTS.some((p) => draft[p] !== s.wording[p]))
  const [problems, setProblems] = useState<string[]>([])
  const [failure, setFailure] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState<'save' | 'approve' | null>(null)
  const editable = canManage && s.status === 'Draft'
  const id = useId()
  const editButton = useRef<HTMLButtonElement>(null)
  const saveButton = useRef<HTMLButtonElement>(null)
  const approveButton = useRef<HTMLButtonElement>(null)
  const freezeButton = useRef<HTMLButtonElement>(null)
  const download = useRef<HTMLAnchorElement>(null)
  const failureRef = useRef<HTMLDivElement>(null)
  // After a save the check refused, the first part it marked takes focus and reads its problems; problems it could not
  // place are read from the message above the sheet, which takes focus instead (A11Y-07).
  const firstProblem = () => {
    const part = PARTS.find((k) => problems.some((p) => p.startsWith(`${partName(k)}:`)))
    return (part ? document.getElementById(`wording-${part}`) : null) ?? failureRef.current
  }
  // Edit wording gives way to Cancel and Save wording: the Intro wording takes focus, Edit wording gets it back when the
  // editor closes, and a save that fails goes to its first problem, or back to Save wording when the check found none.
  useFocusHandoff(draft !== null, { onOpen: () => document.getElementById('wording-intro'), onClose: editButton, busy: busy === 'save', onFail: () => firstProblem() ?? saveButton.current })
  // Approve for leaders waits while its confirmation shows: Approve and freeze takes focus, and Approve for leaders gets it
  // back on Cancel or a failed approval, or Download once the approved summary no longer offers approval.
  useFocusHandoff(confirming, { onOpen: freezeButton, onClose: approveButton, fallback: download })

  const fail = (e: unknown, fallback: string) => {
    const list = problemsOf(e)
    if (list.length) {
      setProblems(list)
      setFailure(errorText(e, fallback))
    } else toast(errorText(e, fallback), 'error')
    // Refused as changed meanwhile, as when reviewers have paused verdicts since the page opened or the summary was
    // approved in another tab: the list loads again and shows the summaries as they are now (govern-1).
    if (e instanceof ApiError && e.status === 409) onChanged()
  }
  const clearProblems = () => {
    setProblems([])
    setFailure(null)
  }
  // The wording this edit started from, so a save stays refused after a 409 reloads the list underneath the open editor (I1).
  const opened = useRef(s.wording)
  const startEdit = () => {
    opened.current = s.wording
    setDraft({ ...s.wording })
    setConfirming(false)
  }
  const cancelEdit = () => {
    setDraft(null)
    clearProblems()
  }
  const change = (part: Part, value: string) => setDraft((d) => (d ? { ...d, [part]: value } : d))

  const save = async () => {
    if (!draft) return
    setBusy('save')
    try {
      const next = await api<SummaryDto>(`/summaries/${s.id}`, { method: 'PATCH', body: { wording: draft, from: opened.current } })
      setS(next)
      setDraft(null)
      clearProblems()
      toast('Wording saved. It passed the check.')
      onChanged()
    } catch (e) {
      fail(e, 'The wording could not be saved. Try again.')
    } finally {
      setBusy(null)
    }
  }

  const approve = async () => {
    setBusy('approve')
    try {
      const next = await api<SummaryDto>(`/summaries/${s.id}/approve`, { method: 'POST', body: { from: s.wording } })
      setS(next)
      setConfirming(false)
      clearProblems()
      toast('Approved and frozen. Leaders have a notice that it is ready.')
      onChanged()
    } catch (e) {
      setConfirming(false)
      fail(e, 'The summary could not be approved. Try again.')
    } finally {
      setBusy(null)
    }
  }

  // The server refuses a download while reviewers pause verdicts, which a plain link never shows, so Download asks for the
  // summary first: a refusal is said, and a pause loads the list again into its note (govern-1, client-b-2). Once the
  // summary may be read, the same link is clicked again, and the flag lets that click's own download go ahead.
  const passing = useRef(false)
  const startDownload = async (e: MouseEvent<HTMLAnchorElement>) => {
    if (passing.current) return
    e.preventDefault()
    try {
      await api(`/summaries/${s.id}`)
      passing.current = true
      download.current?.click()
    } catch (err) {
      fail(err, 'The summary could not be downloaded. Try again.')
    } finally {
      passing.current = false
    }
  }

  const unplaced = problems.filter((p) => !PARTS.some((k) => p.startsWith(`${partName(k)}:`)))

  return (
    <>
      <div className="no-print mb-6 flex max-w-240 flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-wrap items-end gap-3 empty:hidden">
          {draft ? <p className="max-w-xl text-sm text-ink-soft">Only the connecting wording can change; it is rechecked when you save.</p> : left}
        </div>
        <div className="flex flex-wrap gap-3 sm:ml-auto sm:justify-end">
          {/* Keyed, so the swap replaces the buttons: a reused one would keep focus under another name (Edit wording as Cancel). */}
          {draft ? (
            <Fragment key="editing">
              <Button variant="secondary" onClick={cancelEdit} disabled={busy !== null}>
                Cancel
              </Button>
              <Button ref={saveButton} onClick={save} disabled={busy !== null}>
                <CheckCircle2 className="h-4 w-4" aria-hidden /> {busy === 'save' ? 'Checking…' : 'Save wording'}
              </Button>
            </Fragment>
          ) : (
            <Fragment key="reading">
              {editable && (
                <Button ref={editButton} variant="secondary" onClick={startEdit} disabled={busy !== null}>
                  <PenLine className="h-4 w-4" aria-hidden /> Edit wording
                </Button>
              )}
              {editable && (
                <Button ref={approveButton} onClick={() => setConfirming(true)} disabled={confirming || busy !== null}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden /> Approve for leaders
                </Button>
              )}
              <a ref={download} href={`/api/summaries/${s.id}/download`} download onClick={startDownload} className={LINK_BUTTON}>
                <Download className="h-4 w-4" aria-hidden /> Download
              </a>
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer className="h-4 w-4" aria-hidden /> Print
              </Button>
            </Fragment>
          )}
        </div>
      </div>

      {extra}

      {confirming && (
        // The confirmation's sentence names the group and describes Approve and freeze, as on "Other" entries.
        <div role="group" aria-labelledby={`${id}-approval`} className="no-print mb-6 flex max-w-240 flex-wrap items-center justify-between gap-4 border-l-3 border-brand bg-brand-tint px-5 py-4">
          <p id={`${id}-approval`} className="max-w-2xl text-sm leading-relaxed text-ink">
            Approving freezes this summary with your name and today&rsquo;s date and notifies leaders. It cannot be edited afterwards.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy !== null}>
              Cancel
            </Button>
            <Button ref={freezeButton} onClick={approve} disabled={busy !== null} aria-describedby={`${id}-approval`}>
              {busy === 'approve' ? 'Approving…' : 'Approve and freeze'}
            </Button>
          </div>
        </div>
      )}

      {failure && (
        <div ref={failureRef} role="alert" tabIndex={-1} className="no-print mb-6 flex max-w-240 items-start gap-3 border-l-3 border-danger bg-canvas p-5">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-danger" aria-hidden />
          <div>
            <p className="text-sm font-semibold text-ink">{failure}</p>
            {draft ? (
              <p className="mt-1 text-sm text-ink-soft">Fix the parts marked below, then save again.</p>
            ) : (
              <p className="mt-1 text-sm text-ink-soft">Choose Edit wording to fix these parts.</p>
            )}
            {(draft ? unplaced : problems).length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-ink-soft">
                {(draft ? unplaced : problems).map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <Sheet s={s} version={version} draft={draft} onChange={change} problems={problems} />
    </>
  )
}

/**
 * The one-page summary itself: what prints and what leaders read. Names no team or person. `version` is the one the
 * Summary list gives it, when another summary reads alike (B10).
 */
function Sheet({ s, version, draft, onChange, problems }: { s: SummaryDto; version: string | null; draft: Wording | null; onChange: (part: Part, value: string) => void; problems: string[] }) {
  const f = s.facts
  const words = (part: Part, quiet = false) => <Words part={part} text={s.wording[part]} draft={draft} onChange={onChange} problems={problems} quiet={quiet} />
  // The totals are hidden beside a shown unit row when they would leave 1 to 3 teams for the hidden units, as in the
  // download (api-10); with every row hidden, fewer than 4 teams started at all.
  const started =
    f.started !== null && f.startedTeams !== null
      ? <><span className="whitespace-nowrap">{f.started} interventions</span> started on {f.startedTeams} teams by the end of {s.quarterLabel}</>
      : f.followThrough.some((u) => u.teams !== null)
        ? `Interventions started by the end of ${s.quarterLabel} (totals hidden to protect small groups)`
        : `Fewer than 4 teams started an intervention by the end of ${s.quarterLabel}`
  // Kept while the wording is edited, so the memoized charts are not drawn again on each keystroke (UX-16).
  const bars = useMemo(() => f.byType.flatMap((t) => (t.counts ? [{ name: t.type, ...t.counts }] : [])), [f])
  const turnover = useMemo(() => f.turnoverByQuarter.map((q) => ({ label: q.label, value: q.value })), [f])
  const reported = useMemo(() => f.turnoverByQuarter.flatMap((q) => (q.value === null ? [] : [{ label: q.label, value: q.value }])), [f])
  const shownCompletion = f.completion.filter((c) => c.teams !== null).map((c) => `${c.teams} ${c.label.toLowerCase()}`)
  const hiddenCompletion = f.completion.filter((c) => c.teams === null).map((c) => c.label.toLowerCase())

  return (
    // An open sheet on the toolbar's column, like a Gallup report page: its black and gray rules give the structure. It
    // keeps the page's left edge with the Reports tabs and the toolbar (D193). In print it takes two pages and no section
    // splits across them (UX-05): sections keep half their padding, the paired sections stay side by side (each chart
    // shrinks to its column, global.css) and table rows close up.
    <article className="print-page max-w-240 break-words bg-canvas py-8">
      <header className="border-b-3 border-ink pb-6 print:pb-4">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <Eyebrow tone="brand">Leadership summary · {s.quarterLabel}</Eyebrow>
          {/* On screen the demo bar and the footer label the data synthetic (FR-26; the bar can be hidden, D167); the sheet's own
              tag shows when it is printed, as the download keeps its tag (CNT-04). */}
          <span className="hidden rounded-sm border border-line-strong px-1.5 py-px text-2xs font-semibold uppercase tracking-kicker text-muted print:inline-block">Synthetic data</span>
        </div>
        <h1 className="mt-2 font-serif text-3xl leading-display sm:text-4xl">Engagement interventions: what was tried and what followed</h1>
        {/* A reading measure on screen; the printed sheet keeps its width (D74). */}
        <p className="mt-2 max-w-xl text-pretty text-sm leading-relaxed text-ink-soft print:max-w-3xl">
          {andList(s.units)} · {f.teamsCovered} teams · {started}, with verdicts as of that quarter
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-ink-soft">
          {s.status === 'Approved' ? (
            <>
              {/* The line beside it says who approved it and when (FR-12), and which version it is when another summary
                  reads alike, on screen, in print and in the download (B10). */}
              <Chip tone="brand">Frozen</Chip>
              <span>
                Approved {day(s.approvedAt)}
                {s.approvedBy ? ` by ${s.approvedBy}` : ''}
                {version ? ` · ${version}` : ''}
              </span>
            </>
          ) : (
            <>
              <Chip tone="caution">Draft · ready for approval</Chip>
              <span>
                Requested {day(s.createdAt)}
                {version ? ` · ${version}` : ''}
              </span>
            </>
          )}
        </div>
      </header>

      <section aria-label="Verdict counts" className="grid grid-cols-2 gap-6 border-b border-line py-8 md:grid-cols-4 print:break-inside-avoid print:grid-cols-4 print:py-5">
        {f.verdictCounts.map((v) => (
          <div key={v.label}>
            {v.teams === null ? (
              <p className="flex h-13 items-end font-serif text-xl leading-tight text-muted">Fewer than 4</p>
            ) : (
              <p className="tabular w-fit highlight font-serif text-5xl font-semibold leading-none text-ink">{v.teams}</p>
            )}
            <p className="mt-2 text-sm leading-snug text-ink-soft">{COUNT_LABEL[v.label]}</p>
          </div>
        ))}
      </section>

      <section className="py-8 print:break-inside-avoid print:py-4">{words('intro')}</section>

      <section className="grid grid-cols-1 gap-10 border-t border-line py-8 md:grid-cols-2 print:break-inside-avoid print:grid-cols-2 print:py-4">
        <div className="min-w-0">
          <h2 className="font-serif text-2xl">What was tried and completed</h2>
          <table className="mt-4 w-full text-left text-sm">
            <caption className="sr-only">What was tried and completed</caption>
            <thead className="border-b border-ink text-xs text-ink">
              <tr>
                <th className="py-2 pr-3 font-semibold">Intervention type</th>
                <th className="py-2 text-right font-semibold">Teams started</th>
                <th className="py-2 pl-3 text-right font-semibold">Carried out</th>
              </tr>
            </thead>
            {/* Every cell, the row header too, takes the print padding (D197). */}
            <tbody className="divide-y divide-line print:[&_tr>*]:py-1.5">
              {f.byType.map((t) => (
                <tr key={t.type}>
                  <th scope="row" className="py-2.5 pr-3 text-left font-normal text-ink">{t.type}</th>
                  <td className="tabular py-2.5 text-right text-ink">
                    <TeamCount n={t.started} />
                  </td>
                  <td className="tabular py-2.5 pl-3 text-right text-ink">
                    <TeamCount n={t.completedTeams} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-3 text-sm leading-relaxed text-ink-soft">
            {shownCompletion.length > 0 && <>Teams by completion, all types: {shownCompletion.join('; ')}. </>}
            {hiddenCompletion.length > 0 && <>Fewer than 4 teams each, so not shown: {andList(hiddenCompletion)}.</>}
          </p>
        </div>
        <div className="min-w-0">
          <h2 className="font-serif text-2xl">Verdicts by intervention type</h2>
          {bars.length > 0 ? (
            <div className="mt-4">
              <VerdictBars data={bars} height={34 + bars.length * 37} label="Verdicts by intervention type" />
            </div>
          ) : (
            <p className="mt-4 text-sm text-ink-soft">No intervention type has verdict counts of at least 4 teams each yet.</p>
          )}
          {/* A type's counts show only when each covers at least 4 teams and hides no smaller group (B04); the results
              table's note says why once. */}
          <p className="mt-2 text-xs text-muted">Types whose counts are not shown are left out.</p>
        </div>
      </section>

      <section className="border-t border-line py-8 print:break-inside-avoid print:py-4">
        <h2 className="font-serif text-2xl">What improved, what did not, and what to do next</h2>
        <div className="mt-3">{words('results')}</div>
        {/* On phones the table scrolls edge to edge, so the cut falls at the screen edge, and Recommendation stays pinned to
            that edge (UX-02): its own right padding takes the place of the box's, so nothing shows beside it, and the
            column before it keeps a gap from its rule. A wider Verdicts column keeps its counts to three lines. */}
        <ScrollRegion label="Results by intervention type" frame="-mx-6 mt-5 sm:mx-0" className="pl-6 sm:pl-0">
          <table className="w-full min-w-200 text-left text-sm sm:min-w-160">
            <caption className="sr-only">Results by intervention type</caption>
            <thead className="border-b border-ink align-bottom text-xs text-ink">
              <tr>
                <th className="text-balance py-2 pr-4 font-semibold print:text-wrap">Intervention type</th>
                <th className="text-balance py-2 pr-4 font-semibold print:text-wrap">Verdicts</th>
                <th className="text-balance py-2 pr-4 font-semibold print:text-wrap">Tiers · confidence</th>
                <th className="text-balance py-2 text-right font-semibold max-sm:pr-4 print:text-wrap">Outcome change vs similar teams</th>
                <th className="text-balance py-2 pl-6 font-semibold max-sm:sticky max-sm:right-0 max-sm:bg-canvas max-sm:pr-6 max-sm:shadow-edge-l print:text-wrap">Recommendation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-pretty print:text-wrap print:[&_tr>*]:py-1.5">
              {f.byType.map((t) => (
                <ResultRow key={t.type} t={t} />
              ))}
            </tbody>
          </table>
        </ScrollRegion>
        <p className="mt-3 max-w-md text-pretty text-xs leading-relaxed text-muted print:max-w-3xl">
          Tier 2 Before/after uses the team&rsquo;s own baseline; Tier 3 Compared with similar teams. Outcome change is the average intended-outcome result of Tier 3 verdicts. Not shown: counts that could reveal a group of fewer than 4 teams.
        </p>
      </section>

      <section className="grid grid-cols-1 gap-10 border-t border-line py-8 md:grid-cols-2 print:break-inside-avoid print:grid-cols-2 print:py-4">
        <div className="min-w-0">
          <h2 className="font-serif text-2xl">Voluntary turnover by quarter</h2>
          <p className="mt-1 text-xs text-muted">Average across reportable teams in these units, annualized.</p>
          {reported.length > 0 ? (
            <>
              <div className="mt-3">
                <TrendChart data={turnover} height={170} decimals={1} suffix="%" label="Voluntary turnover by quarter" seriesLabel="Average across reportable teams" />
              </div>
              <p className="tabular mt-1 flex justify-between gap-4 text-xs text-muted">
                <span>
                  {reported[0].label}: {reported[0].value.toFixed(1)}%
                </span>
                {reported.length > 1 && (
                  <span>
                    {reported[reported.length - 1].label}: <span className="text-ink">{reported[reported.length - 1].value.toFixed(1)}%</span>
                  </span>
                )}
              </p>
            </>
          ) : (
            <p className="mt-3 text-sm text-ink-soft">Not shown: fewer than 4 teams reported turnover in each quarter.</p>
          )}
        </div>
        <div className="min-w-0">
          <h2 className="font-serif text-2xl">Follow-through by unit</h2>
          <table className="mt-4 w-full text-left text-sm">
            <caption className="sr-only">Follow-through by unit</caption>
            <thead className="border-b border-ink text-xs text-ink">
              <tr>
                <th className="py-2 pr-3 font-semibold">Unit</th>
                <th className="py-2 text-right font-semibold">Teams</th>
                <th className="py-2 pl-3 text-right font-semibold">On-time check-ins</th>
                <th className="py-2 pl-3 text-right font-semibold">Carried out</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line print:[&_tr>*]:py-1.5">
              {f.followThrough.map((u) => (
                <tr key={u.unit}>
                  <th scope="row" className="py-2.5 pr-3 text-left font-normal text-ink">{u.unit}</th>
                  {u.teams === null ? (
                    <td colSpan={3} className="py-2.5 text-right text-muted">
                      Fewer than 4 teams
                    </td>
                  ) : (
                    <>
                      <td className="tabular py-2.5 text-right text-ink">{u.teams}</td>
                      <td className="tabular py-2.5 pl-3 text-right text-ink">{u.onTimeShare === null ? <span className="text-muted">None yet</span> : pct(u.onTimeShare)}</td>
                      <td className="tabular py-2.5 pl-3 text-right text-ink">{u.carriedOutShare === null ? <span className="text-muted">None yet</span> : pct(u.carriedOutShare)}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="border-t border-line py-8 print:break-inside-avoid print:py-4">
        <h2 className="font-serif text-2xl">Main caveats</h2>
        <div className="mt-3">{words('caveats', true)}</div>
        <ul className="mt-4 grid list-disc grid-cols-1 gap-x-10 gap-y-2 text-pretty pl-5 text-sm leading-relaxed text-ink-soft marker:text-subtle md:grid-cols-2 print:grid-cols-2">
          {f.caveats.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </section>

      <section className="border-t border-line pt-8 print:break-inside-avoid print:pt-4">
        {words('closing')}
        <p className="mt-6 max-w-md text-pretty text-xs leading-relaxed text-muted print:max-w-none">
          ImpactLoop · Figures come from fixed rules, and no team is named. Only the connecting wording is written or edited.
        </p>
      </section>
    </article>
  )
}

function TeamCount({ n }: { n: number | null }) {
  return n === null ? <span className="text-muted">Fewer than 4</span> : <>{n}</>
}

function ResultRow({ t }: { t: TypeFacts }) {
  const recommendation = t.recommendation ? (
    <Chip tone={RECOMMENDATION_TONE[t.recommendation]}>{t.recommendation}</Chip>
  ) : (
    <span className="text-xs text-muted">None yet</span>
  )
  // Only a type with verdicts from at least 4 teams gets a recommendation (Section 7); any other shows only that.
  if (!t.recommendation)
    return (
      <tr className="align-top">
        <th scope="row" className="whitespace-nowrap py-3 pr-4 text-left font-semibold text-ink">{t.type}</th>
        <td colSpan={3} className="py-3 pr-4 text-muted">
          Fewer than 4 teams with a verdict
        </td>
        <td className="py-3 pl-6 max-sm:sticky max-sm:right-0 max-sm:bg-canvas max-sm:pr-6 max-sm:shadow-edge-l">{recommendation}</td>
      </tr>
    )
  const counts = t.counts
  const confidences = [...t.confidences].sort((a, b) => CONFIDENCE_ORDER.indexOf(a) - CONFIDENCE_ORDER.indexOf(b))
  const oc = t.outcomeChange
  return (
    <tr className="align-top">
      <th scope="row" className="whitespace-nowrap py-3 pr-4 text-left font-semibold text-ink">{t.type}</th>
      {/* The counts show only when each covers at least 4 teams (B04), the table's note saying so once; the tiers, outcome
          change and recommendation show either way. */}
      <td className="py-3 pr-4 text-ink-soft max-sm:min-w-48">
        {counts ? (
          <>
            {VERDICT_LABELS.filter((l) => counts[l] > 0)
              .map((l) => `${counts[l]} ${l.toLowerCase()}`)
              .join(', ')}
            {t.verdictTeams !== null && <span className="block text-xs text-muted">from {t.verdictTeams} teams</span>}
          </>
        ) : (
          <span className="text-muted">Not shown</span>
        )}
      </td>
      <td className="py-3 pr-4 text-ink-soft">
        {t.tiers.length > 0 && (t.tiers.length === 1 ? `Tier ${t.tiers[0]}` : `Tiers ${andList(t.tiers.map(String))}`)}
        {confidences.length > 0 && <span className="block text-xs text-muted">{andList(confidences)} confidence</span>}
      </td>
      <td className="tabular py-3 text-right text-ink max-sm:pr-4">
        {oc ? (
          <>
            {formatChange(oc.value, outcomeDef(oc.measure)?.decimals ?? 1, oc.unit)}
            <span className="block text-xs text-muted">{oc.name.toLowerCase()}</span>
          </>
        ) : (
          // inline-block so text-balance applies: it wraps as "Fewer than 4 / Tier 3 teams", never splitting "Tier 3".
          <span className="inline-block text-balance text-xs text-muted">Fewer than 4 Tier 3 teams</span>
        )}
      </td>
      <td className="py-3 pl-6 max-sm:sticky max-sm:right-0 max-sm:bg-canvas max-sm:pr-6 max-sm:shadow-edge-l">{recommendation}</td>
    </tr>
  )
}

/** One part of the connecting wording: a paragraph, or a rechecked text box while editing. */
function Words({ part, text, draft, onChange, problems, quiet }: { part: Part; text: string; draft: Wording | null; onChange: (part: Part, value: string) => void; problems: string[]; quiet: boolean }) {
  if (!draft) return text ? <p className={quiet ? 'max-w-xl text-pretty text-sm leading-relaxed text-ink-soft print:max-w-2xl' : 'max-w-xl text-pretty text-base leading-relaxed text-ink print:max-w-2xl'}>{text}</p> : null
  const prefix = `${partName(part)}:`
  const own = problems.filter((p) => p.startsWith(prefix)).map((p) => capitalize(p.slice(prefix.length).trim()))
  const count = countWords(draft[part])
  const id = `wording-${part}`
  return (
    <div>
      <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
        <label htmlFor={id} className="eyebrow">
          {partName(part)} wording
        </label>
        <span id={`${id}-count`} className={cx('tabular text-xs', count > MAX_WORDS ? 'font-semibold text-danger' : 'text-muted')}>
          {count} of {MAX_WORDS} words
        </span>
      </div>
      <textarea
        id={id}
        value={draft[part]}
        onChange={(e) => onChange(part, e.target.value)}
        rows={3}
        maxLength={900}
        aria-invalid={own.length > 0}
        // The word count is the field's hint, read before any problem (D197, forms).
        aria-describedby={own.length > 0 ? `${id}-count ${id}-problems` : `${id}-count`}
        className={cx('w-full rounded-t-sm border-0 border-b-2 bg-surface p-3 text-base leading-relaxed text-ink transition-colors', own.length > 0 ? 'border-danger' : 'border-line-strong focus:border-focus')}
      />
      {own.length > 0 && (
        <ul id={`${id}-problems`} className="mt-1.5 space-y-1 text-sm text-danger">
          {own.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
    </div>
  )
}
