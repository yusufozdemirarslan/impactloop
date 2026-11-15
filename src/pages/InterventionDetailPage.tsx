import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react'
import { Link, useLocation, useNavigate, useNavigationType, useParams } from 'react-router'
import { ChevronDown, ChevronRight, CircleCheck, CircleDashed, CircleMinus, CircleX, EyeOff, LoaderCircle } from 'lucide-react'
import { LOCK_DAYS, MAX_FUTURE_START_DAYS, MAX_PAST_START_DAYS, OTHER_NAME_PATTERN, OWNERS, PRIVACY_MIN, measureName, type InterventionDetailDto, type ShownAssessment, type ShownIntervention } from '../types'
import { api, ApiError, useApi } from '../lib/api'
import { formatDate, formatShortDate, plural, resultLine } from '../lib/format'
import { useWide } from '../lib/media'
import { useTrack } from '../lib/metrics'
import { useUnsavedChanges } from '../lib/unsaved'
import { useUrlChoice } from '../lib/urlState'
import { wholeDates } from '../lib/wholeDates'
import { MOVED_TEXT } from '../../shared/briefing'
import type { PanelState } from '../../shared/api'
import { correctionWarnings } from '../../shared/corrections'
import { correctable as canCorrect, nextStepLinks, stoppable as canStop } from '../../shared/links'
import { addDays, daysBetween, isIsoDate } from '../../shared/dates'
import { useAuth } from '../components/layout/AuthContext'
import { FieldError, FormError, invalidProps, useFocusAfterRender } from '../components/ui/fields'
import { Button, Card, CardHeader, Chip, Container, Eyebrow, KeyValue, RAIL_GRID, Select, SuppressedPanel, Tabs, TEXT_ACTION, TextLink, cx, tabPanelProps, useFocusHandoff } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { NotAvailable } from '../components/layout/RoleGate'
import NotFoundPage from './NotFoundPage'
import { useToast } from '../components/ui/Toast'
import { CaveatsList, DiscussionQuestions, NextStepCard, ShowYourWork, VerdictCard } from '../components/ui/verdict'
import { BeforeAfterChart } from '../components/charts/charts'

type CheckIn = InterventionDetailDto['checkIns'][number]
type HistoryEntry = InterventionDetailDto['history'][number]

// Gallup's field, as Select and SearchField draw it (red while it has a problem); 16 px text on phones so the browser
// does not zoom in.
const fieldClass = 'flex flex-col gap-1.5 text-2xs font-semibold uppercase tracking-kicker text-ink-soft'
const inputClass = 'h-11 rounded-t-sm border-0 border-b-2 border-line-strong bg-surface px-3 text-base font-normal normal-case tracking-normal text-ink transition-colors focus:border-focus aria-[invalid=true]:border-danger sm:h-10 sm:text-sm'

/** FR-05 to FR-10 and FR-14: one intervention's result, chart, next step and history. */
export default function InterventionDetailPage() {
  const { id = '' } = useParams()
  // Keyed by id: another intervention's data never shows while this one loads.
  return <InterventionLoader key={id} id={id} />
}

function InterventionLoader({ id }: { id: string }) {
  const state = useApi<InterventionDetailDto>(`/interventions/${encodeURIComponent(id)}`, { live: true })
  // R-11: one verdict view per opened page, once it has loaded; the server looks up what it showed and keeps no id.
  useTrack(state.data ? { event: 'verdict_viewed', source: 'detail', interventionId: state.data.intervention.id } : null)
  // An id that does not exist, or one outside the scope, gets Page not found or Not available, as the server answers its
  // address (E2E-04).
  if (state.error?.status === 404) return <NotFoundPage />
  if (state.error?.status === 403) return <NotAvailable reason={state.error.message} />
  return (
    <Loadable state={state} skeleton="crumb" label="Loading intervention">
      {(d) => <InterventionDetail d={d} reload={state.reload} />}
    </Loadable>
  )
}

function InterventionDetail({ d, reload }: { d: InterventionDetailDto; reload: () => void }) {
  const { user, meta } = useAuth()
  const iv = d.intervention
  const a = iv.assessment
  // The expansion link logs the same type, focus item and outcome with no team chosen, since similar teams stay unnamed
  // (R-12, FR-06): only an active menu option, or Other, can be logged again.
  const loggable = iv.type === 'Other' || meta.menu.some((m) => m.type === iv.type && m.status === 'Active')
  const [panel, setPanel] = useState<'correct' | 'stop' | null>(null)
  // Check-ins end at a stop or when the fourth after quarter arrives (FR-03, D22), and the server then refuses a stop
  // (home-4). A correction is offered while check-ins are open, and while one can still change what is assessed: within
  // 14 days of logging, as for an entry logged after its fourth after quarter had arrived.
  // The same rules Loopy's hand-off checks (P1, shared/links.ts).
  const stoppable = canStop(iv)
  const correctable = canCorrect(iv, meta.currentDate)
  // The panels act on an active intervention: a confirmed stop closes its panel once the page shows the stopped result.
  const shown = (panel === 'correct' && correctable) || (panel === 'stop' && stoppable) ? panel : null
  // Correct's and Stop intervention's buttons, the panel last opened, and the result.
  const panelButtons = { correct: useRef<HTMLButtonElement>(null), stop: useRef<HTMLButtonElement>(null) }
  const opened = useRef<'correct' | 'stop'>('correct')
  const result = useRef<HTMLDivElement>(null)
  // Cancel, Keep it running and a saved correction close the panel: focus goes back to the button that opened it. A
  // confirmed stop removes both buttons, and focus goes to the result's title, which now reads Stopped (A11Y-01).
  useFocusHandoff(shown !== null, { onClose: () => panelButtons[opened.current].current, fallback: () => result.current?.querySelector('h2') })
  // A2 and P1: Loopy's "Open the Stop panel" or "Open the Correct panel" link (?panel=stop|correct) opens it, here or from
  // another page, with the date Loopy read in router state; only Confirm stop or Save correction writes. Both are read
  // once: the address loses them at once, so a reload, Back or Forward opens no panel. The navigation blocker asks before
  // any ?panel= link replaces a panel holding unsaved input (unsaved.tsx), with or without router state. An entry
  // that can no longer be stopped says so instead, until the next page change.
  const { pathname, search, key, hash, state } = useLocation()
  const navigate = useNavigate()
  const navigation = useNavigationType()
  const [stopRefused, setStopRefused] = useState(false)
  const [opening, setOpening] = useState<{ key: string; date?: string }>({ key })
  useEffect(() => {
    const asked = new URLSearchParams(search).get('panel')
    const p = asked === 'stop' || asked === 'correct' ? asked : null
    // Clearing the address is this page's own replace, which keeps what the link said.
    if (!p) return void (navigation !== 'REPLACE' && setStopRefused(false))
    const date = (state as PanelState | null)?.date
    const rest = new URLSearchParams(search)
    rest.delete('panel')
    navigate({ pathname, search: `${rest}` ? `?${rest}` : '', hash }, { replace: true, preventScrollReset: true })
    setStopRefused(p === 'stop' && !stoppable)
    if (!(p === 'stop' ? stoppable : correctable)) return
    opened.current = p
    setOpening({ key, date: isIsoDate(date) ? date : undefined })
    setPanel(p)
  }, [key])
  // E4: the briefing's "What moved" lines open the entry at its earlier results (#earlier-results), as Home's dashboard link opens its table.
  const earlier = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const el = earlier.current
    if (hash !== '#earlier-results' || !el) return
    el.open = true
    el.scrollIntoView({ block: 'start' })
    el.querySelector('summary')?.focus({ preventScroll: true })
  }, [key])
  const toggle = (p: 'correct' | 'stop') => {
    opened.current = p
    // The page's own buttons open a panel with the entry's values: Loopy's date was for the panel its link opened, once.
    setOpening((o) => ({ key: o.key }))
    setPanel((current) => (current === p ? null : p))
  }
  const finish = () => {
    setPanel(null)
    reload()
  }

  // Each part is built once, and the layout for the screen's width places it (A11Y-08). Crossing 1024 px, as when a tablet
  // turns, draws the parts afresh, with their sections closed.
  const wide = useWide()
  // Not reportable: the privacy panel states the reason, so the card repeats it neither in its explanation nor under What
  // is missing. Every explanation here is the rules' own, so the card has no source line (D193).
  const verdict = <VerdictCard ref={result} a={a.state === 'not-reportable' ? { ...a, missing: [], explanation: '' } : a} source={null} />
  const chart = <HeadlineChart d={d} />
  // The step's own links, by the rule Loopy's cards and the briefing use (A2, D193); Stop intervention sits by the title,
  // and Record check-ins shows only while one can be recorded (overdue, or due within 14 days, as Check-ins lists them).
  const links = nextStepLinks(
    a,
    { id: iv.id, type: iv.type, otherName: iv.otherName, focusItem: iv.focusItem, outcome: iv.outcome, teamFunction: d.team.function, open: stoppable },
    { role: user.role, canLog: user.screens.includes('log') && loggable, teams: meta.teams.length },
  ).filter((l) => l.kind !== 'stop' && (l.kind !== 'checkins' || (user.screens.includes('checkins') && d.checkIns.some((c) => !c.recordedDate && (c.overdue || daysBetween(meta.currentDate, c.dueDate) <= 14)))))
  const nextStep = (
    <NextStepCard
      a={a}
      action={
        links.length ? (
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            {links.map((l) => (
              <TextLink key={l.kind} to={l.to} state={l.state} className="text-balance">
                {l.text}
              </TextLink>
            ))}
          </div>
        ) : d.stopUndo ? (
          <UndoStop iv={iv} team={d.team.name} note={d.stopUndo} onDone={reload} />
        ) : undefined
      }
    />
  )
  // H4: an undone stop takes its button away, and focus goes to the result's title, which no longer reads Stopped.
  useFocusHandoff(!!d.stopUndo, { fallback: () => result.current?.querySelector('h2') })
  const details = <DetailsCard d={d} />
  // The collapsed sections, in two ruled lists: the main column's, under the chart, and the side column's.
  const work = (
    <>
      <Disclosure title="Show your work">
        <ShowYourWork a={a} />
      </Disclosure>
      <Disclosure title="Change history" meta={d.history.length ? plural(d.history.length, 'change') : 'None'}>
        <HistoryList history={d.history} />
      </Disclosure>
      {/* E4: the results this entry showed before each quarter add, kept as history (PRD Section 7, Updates). */}
      {d.earlierResults.length > 0 && (
        <Disclosure ref={earlier} id="earlier-results" title="Earlier results" meta={d.earlierResults.length}>
          <ul className="space-y-4 text-sm leading-snug">
            {d.earlierResults.map((e) => (
              <li key={e.quarterId}>
                <p className="font-semibold text-ink">{resultLine(e)}</p>
                <p className="mt-0.5 text-ink-soft">{e.completion}</p>
                {e.flags.length > 0 && <p className="mt-0.5 text-ink-soft">Why confidence was lowered: {e.flags.join('; ')}</p>}
                <p className="mt-0.5 text-xs text-muted">{MOVED_TEXT.stood(formatDate(e.until), e.quarterLabel)}</p>
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </>
  )
  const side = (
    <>
      <Disclosure title="Completion check-ins" meta={checkInSummary(d)} flush>
        <CheckInList d={d} />
      </Disclosure>
      {a.caveats.length > 0 && (
        <Disclosure title="Caveats" meta={a.caveats.length}>
          <CaveatsList a={a} />
        </Disclosure>
      )}
      {d.discussion && (
        <Disclosure title="Discussion questions" meta={<span translate="no">{d.discussion.item.id}</span>}>
          <DiscussionQuestions discussion={d.discussion} reviewQuestions={meta.reviewQuestions} notice={meta.gallupNotice} />
        </Disclosure>
      )}
    </>
  )

  return (
    <Container>
      <nav aria-label="Breadcrumb" className="pt-8 text-sm text-muted">
        {/* An ordered list, so the trail reads as steps in order (D197, breadcrumbs); the chevron stays decorative. */}
        <ol className="flex items-center gap-1.5">
          <li className="flex">
            <Link to="/interventions" className="inline-flex min-h-6 items-center">
              Interventions
            </Link>
          </li>
          <li className="flex items-center gap-1.5">
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            <span aria-current="page" translate="no">{iv.id}</span>
          </li>
        </ol>
      </nav>
      <header className="flex flex-wrap items-end justify-between gap-6 pb-8 pt-4">
        <div className="min-w-0 max-w-3xl">
          <Eyebrow tone="brand">
            {d.team.function} · {d.team.unitName}
          </Eyebrow>
          <h1 className="mt-2 break-words text-pretty font-serif text-3xl leading-display sm:text-4xl">
            {iv.typeLabel} on {d.team.name}
          </h1>
          <p className="mt-3 text-pretty text-lg font-light text-ink">
            {/* Each "·" stays on the line of the phrase before it, so no line starts with one. The outcome and "Started" with
                its date never break, and from 640 px the focus item does not either; on a phone a long focus item may wrap,
                and its "·" with it. */}
            Focus item <span className="sm:whitespace-nowrap"><strong className="font-semibold text-ink">{measureName(iv.focusItem)}</strong> ·</span>{' '}
            Intended outcome <span className="whitespace-nowrap"><strong className="font-semibold text-ink">{measureName(iv.outcome).toLowerCase()}</strong> ·</span>{' '}
            <span className="whitespace-nowrap">Started {formatDate(iv.startDate)}</span>
          </p>
        </div>
        {correctable && (
          <div className="no-print flex flex-wrap items-center gap-3">
            <Button ref={panelButtons.correct} variant="secondary" onClick={() => toggle('correct')} aria-expanded={shown === 'correct'} className="aria-expanded:bg-brand-tint">
              Correct
            </Button>
            {stoppable && (
              <Button ref={panelButtons.stop} variant="secondary" onClick={() => toggle('stop')} aria-expanded={shown === 'stop'} className="aria-expanded:bg-brand-tint">
                Stop intervention
              </Button>
            )}
          </div>
        )}
      </header>

      {stopRefused && (
        <p className="mb-8 bg-surface p-4 text-sm text-ink-soft">
          {iv.status === 'Stopped' ? 'This intervention is already stopped.' : 'Check-ins have ended, so this intervention can no longer be stopped.'}
        </p>
      )}
      {/* Keyed by the link that opened it, so a second hand-off opens the panel afresh with its own date. */}
      {shown === 'correct' && <CorrectForm key={opening.key} iv={iv} start={opening.date} onDone={finish} onCancel={() => setPanel(null)} />}
      {/* A confirmed stop keeps its panel, busy, until the page shows the stopped result. */}
      {shown === 'stop' && <StopForm key={opening.key} iv={iv} date={opening.date} onDone={reload} onCancel={() => setPanel(null)} />}

      {wide ? (
        // Wider screens keep the approved two columns.
        <div className={cx('flex flex-col gap-8 lg:grid lg:items-start', RAIL_GRID)}>
          <div className="space-y-8">
            {verdict}
            {chart}
            <div className="divide-y divide-line border-y border-line">{work}</div>
          </div>
          <aside className="space-y-6">
            {nextStep}
            {details}
            <div className="divide-y divide-line border-y border-line">{side}</div>
          </aside>
        </div>
      ) : (
        // Phones read one column in the order shown, which Tab and screen readers follow too (A11Y-08): verdict, next step,
        // chart and details, then the collapsed sections as one ruled list, the side column's first.
        <div className="flex flex-col gap-8">
          {verdict}
          {nextStep}
          {chart}
          {details}
          <div className="divide-y divide-line border-y border-line">
            {side}
            {work}
          </div>
        </div>
      )}
    </Container>
  )
}

/** The side column's details: what was logged (FR-02), the completion the rules found, and the status. */
function DetailsCard({ d }: { d: InterventionDetailDto }) {
  const { user } = useAuth()
  const iv = d.intervention
  const loggedAfter = daysBetween(iv.startDate, iv.loggedDate)
  return (
    // Open, not boxed: a serif title over its key-value grid, between the callout and the ruled list. On phones it starts
    // at the page's gutter, as the open chart above it does (D193).
    <Card className="!border-0 px-6 py-0 max-sm:px-0">
      <h2 className="mb-4 font-serif text-xl font-semibold leading-tight text-ink">Intervention details</h2>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 md:max-lg:grid-cols-3">
        {/* The link takes 2 px of padding, as a TextLink does, so its target is at least 24 px tall (E2E-14); the negative
            margin keeps its text in line with the Owner beside it. */}
        <KeyValue label="Team">
          {user.screens.includes('teams') ? (
            <Link to={`/teams/${d.team.id}`} className="-my-0.5 inline-block py-0.5">
              {d.team.name}
            </Link>
          ) : (
            d.team.name
          )}
        </KeyValue>
        <KeyValue label="Owner">{iv.owner}</KeyValue>
        <KeyValue label="Logged">
          {formatShortDate(iv.loggedDate)}
          {loggedAfter > 0 && <span className="block text-xs text-muted">{plural(loggedAfter, 'day')} after start</span>}
        </KeyValue>
        <KeyValue label="Check-in interval">Every {iv.checkInWeeks} weeks</KeyValue>
        <KeyValue label="Completion">{iv.assessment.completion}</KeyValue>
        <KeyValue label="Status">{iv.status}</KeyValue>
      </dl>
    </Card>
  )
}

/**
 * A collapsed row for secondary detail; the rows of a group share Gallup-style rules instead of boxes. One line: its title,
 * then a short muted meta such as a count (D193). The title is also a heading for screen readers, outside the summary,
 * whose content is read as one button, so heading navigation finds the section (A11Y-05).
 */
function Disclosure({ title, meta, children, flush = false, id, ref }: { title: string; meta?: ReactNode; children: ReactNode; flush?: boolean; id?: string; ref?: Ref<HTMLDetailsElement> }) {
  return (
    <>
      <h2 className="sr-only">{title}</h2>
      <details ref={ref} id={id} className="group bg-canvas">
        <summary className="flex cursor-pointer list-none items-start justify-between gap-4 px-6 py-4 transition-colors hover:bg-surface active:bg-surface [&::-webkit-details-marker]:hidden">
          {/* The space keeps the title and meta apart in the summary's text; between flex items it takes no room. */}
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-serif text-lg font-semibold leading-tight text-ink">{title}</span>{' '}
            {meta !== undefined && <span className="text-sm text-muted">{meta}</span>}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 self-center text-muted transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className={cx('border-t border-line', !flush && 'px-6 py-4')}>{children}</div>
      </details>
    </>
  )
}

// ---------------------------------------------------------------- chart (FR-09)

function HeadlineChart({ d }: { d: InterventionDetailDto }) {
  const a = d.intervention.assessment
  // The measure lives in the address (UX-07), so a reload, Back and a shared link keep the chart the reader chose.
  const [measure, setMeasure] = useUrlChoice<string>('measure', d.charts[0]?.measure ?? '', d.charts.map((c) => c.measure))
  const panelId = useId()
  if (a.state === 'not-reportable') return <NotReportable a={a} teamName={d.team.name} checkInsOpen={d.intervention.checkInsOpen} />
  const chart = d.charts.find((c) => c.measure === measure) ?? d.charts[0]
  // The server draws no chart for a team below the privacy minimum (server/routes/read.ts), and a result that is still
  // reportable there is a stopped intervention, so the privacy minimum is the only reason a chart is missing (UX-14).
  if (!chart)
    return (
      <EmptyState
        title="No chart: below the privacy minimum"
        text={`${d.team.name} has fewer than ${PRIVACY_MIN} members, so its survey results and outcomes are excluded from every view and calculation, charts included.`}
      />
    )
  return (
    // On open white, as on Ask, under one title that says what is compared; the figure's caption names the measure (D193).
    <Card className="border-0">
      <CardHeader title={`${d.team.name} vs ${chart.hasComparison ? 'similar teams' : 'its own baseline'}`} className={cx('max-sm:px-0', d.charts.length > 1 && '!border-b-0')} />
      {d.charts.length > 1 && (
        <div className="px-6 pt-4 max-sm:px-0">
          <Tabs
            label="Headline measure"
            value={chart.measure as string}
            onChange={setMeasure}
            options={d.charts.map((c) => ({ value: c.measure as string, label: c.name }))}
            panelId={panelId}
          />
        </div>
      )}
      <div {...tabPanelProps(panelId, chart.measure as string, d.charts.length > 1)} className="px-6 py-5 max-sm:px-0">
        <BeforeAfterChart chart={chart} teamLabel={d.team.name} />
        <p className="mt-3 max-w-md text-pretty text-xs leading-relaxed text-muted">{chartNote(a, chart.hasComparison)}</p>
      </div>
    </Card>
  )
}

function chartNote(a: ShownAssessment, hasComparison: boolean) {
  const parts = [
    a.plan.baseline.length
      ? `Baseline: ${a.plan.baseline.length} quarters before the start${a.plan.skipped.length ? ', with the quarter in between skipped' : ''}.`
      : 'No baseline quarter before the start.',
  ]
  // The key already says the line is dashed and one combined average (D193).
  if (hasComparison && a.comparison) parts.push(`Similar teams: ${a.comparison.description}.`)
  // The shaded after quarters are those that arrived, as the key names them; the note says how many the result uses only
  // when that is fewer: those reportable for its measures (home-5, D193). Both headline lines use the same quarters.
  const arrived = a.plan.after.length
  const used = a.lines[0]?.quartersUsed
  if (!arrived) parts.push('No after quarter has arrived yet.')
  else if (used !== undefined && used < arrived) parts.push(`Shaded: after quarters (${arrived} of 4); the result uses ${used} of them.`)
  return parts.join(' ')
}

/**
 * Results below the privacy minimum show no numbers or charts. The panel states the privacy reason once; the verdict card
 * leaves it out (D193). It says check-ins can still be recorded only while they can be: they end at a stop or as the
 * fourth after quarter arrives, as the check-in list beside it says (client-a-1).
 */
function NotReportable({ a, teamName, checkInsOpen }: { a: ShownAssessment; teamName: string; checkInsOpen: boolean }) {
  if (a.belowPrivacyMinimum) return <SuppressedPanel teamName={teamName} />
  return (
    <div className="flex items-start gap-3 bg-surface p-6">
      <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
      <div>
        <p className="text-sm font-semibold text-ink">Not reportable: below the privacy minimum</p>
        <p className="mt-1 text-sm leading-relaxed text-ink-soft">
          {a.missing[0] ?? 'Too few survey quarters before the start meet the privacy minimum.'} This result shows no numbers or charts.
          {checkInsOpen && ' Check-ins can still be recorded.'}
        </p>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- check-ins (FR-03)

function checkInSummary(d: InterventionDetailDto): ReactNode {
  if (!d.checkIns.length) return 'None scheduled'
  const recorded = d.checkIns.filter((c) => c.recordedDate).length
  // An active intervention's check-ins end too once its fourth after quarter arrives, as the server reports (home-3).
  if (!d.intervention.checkInsOpen) return `${recorded} recorded, check-ins ended`
  const next = d.checkIns.find((c) => !c.recordedDate && !c.overdue)
  const overdue = d.checkIns.filter((c) => c.overdue).length
  // The summary line breaks before the date, never inside it or its overdue note (narrow phones split "Nov 2," from "2026").
  return (
    <>
      {recorded} recorded
      {next && (
        <>
          , next due <span className="whitespace-nowrap">{formatShortDate(next.dueDate)}</span>
        </>
      )}
      {overdue > 0 && <span className="whitespace-nowrap text-caution">{` · ${overdue} overdue`}</span>}
    </>
  )
}

function CheckInList({ d }: { d: InterventionDetailDto }) {
  const { user, meta } = useAuth()
  // Closed check-ins list what was recorded, with nothing upcoming and nothing to record (home-3).
  const active = d.intervention.checkInsOpen
  // None at all: while check-ins run, none remain. Once they have ended, none was ever due: a schedule holds only the
  // dates before the fourth after quarter arrives, and a stop removes the unrecorded ones due after it (client-a-3).
  if (!d.checkIns.length)
    return (
      <div className="p-6">
        <EmptyState
          title="No check-ins scheduled"
          text={active ? 'Check-ins run from the start date until a stop or the final verdict, and none remain for this intervention.' : 'Check-ins ended before any was due, so there is nothing to record.'}
        />
      </div>
    )
  const next = active ? d.checkIns.find((c) => !c.recordedDate && !c.overdue) : undefined
  const rows = d.checkIns.filter((c) => c.recordedDate || c.overdue || c === next).sort((x, y) => y.dueDate.localeCompare(x.dueDate))
  const later = next ? d.checkIns.filter((c) => !c.recordedDate && !c.overdue && c !== next) : []
  const recordable = active && user.screens.includes('checkins') && (rows.some((c) => c.overdue) || (!!next && daysBetween(meta.currentDate, next.dueDate) <= 14))
  // E3 (S11): the lock date, while a corrected start date, focus item or outcome still changes what is assessed (LOCK_DAYS).
  const lockDate = daysBetween(d.intervention.loggedDate, meta.currentDate) <= LOCK_DAYS ? addDays(d.intervention.loggedDate, LOCK_DAYS) : null
  // An open list always shows the next or an overdue check-in, so no row means check-ins have ended with none recorded,
  // and each one left came due before they ended (client-a-3, cross-2).
  if (!rows.length)
    return (
      <div className="p-6">
        <EmptyState title="No check-ins recorded" text="None was recorded before check-ins ended, and none can be recorded now." />
      </div>
    )
  return (
    <>
      <ul className="divide-y divide-line">
        {rows.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3 px-6 py-2.5 text-sm">
            <span className="flex items-center gap-2">
              <CheckInIcon c={c} />
              <span className="text-ink">{c.recordedDate ? c.response : c.overdue ? (active ? 'Overdue' : 'Not recorded') : 'Upcoming'}</span>
            </span>
            <span className="tabular flex items-center gap-2 whitespace-nowrap text-muted">
              {c.late && (
                <Chip tone="caution">
                  Late
                </Chip>
              )}
              Due {formatShortDate(c.dueDate)}
            </span>
          </li>
        ))}
      </ul>
      {(later.length > 0 || recordable || lockDate) && (
        <div className="space-y-2 border-t border-line px-6 py-3 text-xs text-muted">
          {later.length > 0 && (
            <p>
              {later.length} more scheduled, through {formatShortDate(later[later.length - 1].dueDate)}.
            </p>
          )}
          {lockDate && <p className="max-w-md text-pretty">After {formatShortDate(lockDate)}, changes to the start date, focus item, or outcome no longer alter what is assessed.</p>}
          {recordable && <TextLink to={`/check-ins?intervention=${d.intervention.id}`}>Record check-ins</TextLink>}
        </div>
      )}
    </>
  )
}

function CheckInIcon({ c }: { c: CheckIn }) {
  if (!c.recordedDate) return c.overdue ? <CircleX className="h-4 w-4 text-caution" aria-hidden /> : <CircleDashed className="h-4 w-4 text-muted" aria-hidden />
  if (c.response === 'Done as planned') return <CircleCheck className="h-4 w-4 text-brand-strong" aria-hidden />
  if (c.response === 'Partly done') return <CircleMinus className="h-4 w-4 text-caution" aria-hidden />
  return <CircleX className="h-4 w-4 text-danger" aria-hidden />
}

// ---------------------------------------------------------------- change history (FR-03)

const FIELD_LABELS: Record<string, string> = {
  focusItem: 'Focus item',
  outcome: 'Intended outcome',
  startDate: 'Start date',
  owner: 'Owner',
  checkInWeeks: 'Check-in interval',
  otherName: 'Name',
  playbookCategory: 'Playbook category',
}
const KIND_LABELS: Record<string, string> = { correct: 'Correction', stop: 'Stop', unstop: 'Stop undone', categorize: 'Categorized', uncategorize: 'Category undone', 'check-in': 'Check-in undone' }

const asDate = (v: string) => (isIsoDate(v.slice(0, 10)) ? formatShortDate(v.slice(0, 10)) : v)

function changeValue(field: string, v: string | null) {
  if (v === null || v === '') return 'none'
  if (field === 'focusItem' || field === 'outcome') return measureName(v)
  if (field === 'startDate') return asDate(v)
  if (field === 'checkInWeeks') return `every ${v} weeks`
  return v
}

function describeChange(h: HistoryEntry) {
  if (h.kind === 'stop') return `Stopped as of ${h.to ? asDate(h.to) : 'the stop date'}`
  // H4: the stop is taken back, and the check-ins it removed return.
  if (h.kind === 'unstop') return `Stop as of ${h.from ? asDate(h.from) : 'the stop date'} undone`
  // An undone check-in (R-02): the field is its name, such as "Check-in 3".
  if (h.kind === 'check-in') return `${h.field}: ${h.from ?? 'not recorded'} → ${h.to ?? 'not recorded'}`
  return `${FIELD_LABELS[h.field] ?? h.field}: ${changeValue(h.field, h.from)} → ${changeValue(h.field, h.to)}`
}

function assessmentNote(h: HistoryEntry) {
  if (h.kind === 'check-in') return 'Completion is reassessed'
  if (!['focusItem', 'outcome', 'startDate'].includes(h.field)) return null
  if (h.affectsAssessment) return 'The assessment uses the new value'
  return h.field === 'startDate' ? 'The assessment keeps the original start date' : 'The assessment keeps the original; the new measure is exploratory'
}

function HistoryList({ history }: { history: HistoryEntry[] }) {
  if (!history.length)
    return <EmptyState title="Nothing corrected or stopped" text="Corrections, stops and undone check-ins appear here with the earlier value, the date, and whether the assessment uses the change." />
  return (
    <ol className="divide-y divide-line">
      {history.map((h, i) => (
        <li key={`${h.at}-${h.field}-${i}`} className="py-3 first:pt-0 last:pb-0">
          {/* Each date stays on one line, as in the server's text elsewhere (CNT-16, home-7). */}
          <p className="text-sm text-ink">{wholeDates(describeChange(h))}</p>
          <p className="mt-0.5 text-xs text-muted">{wholeDates([KIND_LABELS[h.kind] ?? h.kind, asDate(h.at), assessmentNote(h)].filter(Boolean).join(' · '))}</p>
        </li>
      ))}
    </ol>
  )
}

// ---------------------------------------------------------------- actions (FR-03)

/** The message for a correction that changes nothing (UX-06). */
const NOTHING_TO_SAVE = 'Nothing to save yet: change at least one field.'

function CorrectForm({ iv: latest, start, onDone, onCancel }: { iv: ShownIntervention; start?: string; onDone: () => void; onCancel: () => void }) {
  const { meta } = useAuth()
  const toast = useToast()
  // As it opened: a background reload (F11) must not change what counts as edited or what the stale guard sends (I1).
  const iv = useRef(latest).current
  const [focusItem, setFocusItem] = useState<string>(iv.focusItem)
  const [outcome, setOutcome] = useState<string>(iv.outcome)
  // P1: the start date Loopy read from the asker's words, a change like any typed one until saved.
  const [startDate, setStartDate] = useState(start ?? iv.startDate)
  const [owner, setOwner] = useState(iv.owner)
  const [weeks, setWeeks] = useState(String(iv.checkInWeeks))
  const [otherName, setOtherName] = useState(iv.otherName ?? '')
  const [busy, setBusy] = useState(false)
  // Once Save has been pressed, the form is checked again as it changes, so a message goes as soon as it is dealt with.
  const [checked, setChecked] = useState(false)
  // What the server said about the last save.
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const dateField = useRef<HTMLInputElement>(null)
  const nameField = useRef<HTMLInputElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const focusAfterRender = useFocusAfterRender()
  const isOther = iv.type === 'Other'
  const name = otherName.trim()

  // The start date is required, and a changed name follows the Log form's rule (the server's own).
  const problems = {
    start: isIsoDate(startDate) ? null : 'Choose a start date.',
    name:
      !isOther || name === (iv.otherName ?? '')
        ? null
        : name.length < 2 || name.length > 60
          ? 'Give the “Other” entry a short name of 2 to 60 characters.'
          : OTHER_NAME_PATTERN.test(name)
            ? null
            : 'Use letters, numbers and simple punctuation only.',
  }
  const shown = checked ? problems : { start: null, name: null }

  // Only changed fields are sent; the server keeps the earlier values in the change history.
  const body: Record<string, string | number> = {}
  if (focusItem !== iv.focusItem) body.focusItem = focusItem
  if (outcome !== iv.outcome) body.outcome = outcome
  if (startDate !== iv.startDate) body.startDate = startDate
  if (owner !== iv.owner) body.owner = owner
  if (Number(weeks) !== iv.checkInWeeks) body.checkInWeeks = Number(weeks)
  if (isOther && name !== (iv.otherName ?? '')) body.otherName = name
  const dirty = Object.keys(body).length > 0
  // A change not yet saved asks before the page changes (UX-03).
  useUnsavedChanges(dirty)
  const locked = daysBetween(iv.loggedDate, meta.currentDate) > LOCK_DAYS
  // Save stays enabled unless it is busy: a correction that changes nothing says so instead (UX-06).
  const formMessage = error ?? (checked && !problems.start && !problems.name && !dirty ? NOTHING_TO_SAVE : null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    setChecked(true)
    setError(null)
    const first = problems.start ? dateField : problems.name ? nameField : null
    if (first) {
      focusAfterRender(() => first.current)
      return
    }
    if (!dirty) return
    setBusy(true)
    try {
      // Each changed field with the value the form opened with, so a stale tab is refused instead of overwriting (I1).
      const from = Object.fromEntries(Object.keys(body).map((k) => [k, iv[k as keyof typeof iv]]))
      const r = await api<{ changed: number; locked?: boolean; note?: string | null }>(`/interventions/${encodeURIComponent(iv.id)}`, { method: 'PATCH', body: { ...body, from } })
      toast(r.note || (r.changed ? 'Correction saved. The change history keeps the earlier values.' : 'Nothing changed.'))
      onDone()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The correction could not be saved. Try again.')
      setBusy(false)
      // Save was busy, so focus fell to the page: the message takes it (A11Y-07).
      focusAfterRender(() => errorRef.current)
    }
  }

  return (
    <Card className="mb-8 p-5 motion-drop sm:p-6">
      <form onSubmit={submit} noValidate>
        <h2 className="font-serif text-xl font-semibold leading-tight text-ink">Correct this intervention</h2>
        <p className="mt-1 text-sm text-ink-soft">Fix details logged by mistake. Earlier values stay in the change history.</p>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Select
            label="Focus item"
            value={focusItem}
            onChange={setFocusItem}
            options={meta.items.filter((i) => i.id !== 'Q00').map((i) => ({ value: i.id, label: `${i.id} ${i.name}` }))}
          />
          <Select label="Intended outcome" value={outcome} onChange={setOutcome} options={meta.outcomes.map((o) => ({ value: o.id, label: o.intendedOutcome }))} />
          {/* Each field and its message share a grid cell. */}
          <div>
            <label className={fieldClass}>
              Start date
              {/* The Log form's limits, the earliest as of the day this entry was logged; the server enforces both (B05). */}
              <input
                ref={dateField}
                type="date"
                required
                value={startDate}
                min={addDays(iv.loggedDate, -MAX_PAST_START_DAYS)}
                max={addDays(meta.currentDate, MAX_FUTURE_START_DAYS)}
                onChange={(e) => setStartDate(e.target.value)}
                className={inputClass}
                {...invalidProps(id, 'start', shown.start)}
              />
            </label>
            <FieldError prefix={id} field="start" message={shown.start} alert />
          </div>
          <Select label="Owner" value={owner} onChange={setOwner} options={OWNERS.map((o) => ({ value: o, label: o }))} />
          <Select label="Check-in interval" value={weeks} onChange={setWeeks} options={[2, 3, 4, 5, 6, 7, 8].map((n) => ({ value: String(n), label: `Every ${n} weeks` }))} />
          {isOther && (
            <div>
              <label className={fieldClass}>
                Name
                <input
                  ref={nameField}
                  type="text"
                  required
                  value={otherName}
                  maxLength={60}
                  onChange={(e) => setOtherName(e.target.value)}
                  // The entry's own name: nothing for the browser to offer from earlier forms or mark as misspelled, as on
                  // the Log form (UX-19, K5).
                  autoComplete="off"
                  spellCheck={false}
                  className={inputClass}
                  {...invalidProps(id, 'name', shown.name)}
                />
              </label>
              <FieldError prefix={id} field="name" message={shown.name} alert />
            </div>
          )}
        </div>
        {locked && (
          <p className="mt-4 max-w-3xl text-sm leading-relaxed text-ink-soft">
            Logged more than {LOCK_DAYS} days ago: a new start date, focus item or outcome is recorded, but the assessment keeps the original and shows new measures as exploratory.
          </p>
        )}
        {/* H1: what a new start does to the result, before Save and never blocking it. */}
        {isIsoDate(startDate) &&
          correctionWarnings(iv, startDate, meta.currentDate).map((w) => (
            <p key={w} className="mt-4 max-w-3xl text-sm leading-relaxed text-ink-soft">
              {w}
            </p>
          ))}
        <FormError ref={errorRef} message={formMessage} className="mt-4" />
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />}
            Save correction
          </Button>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        </div>
      </form>
    </Card>
  )
}

function StopForm({ iv, date: read, onDone, onCancel }: { iv: ShownIntervention; date?: string; onDone: () => void; onCancel: () => void }) {
  const { meta } = useAuth()
  const toast = useToast()
  // P1: the stop date Loopy read from the asker's words, checked here before Confirm stop like any other.
  const [date, setDate] = useState(read ?? meta.currentDate)
  // A stop date changed from today asks before the page changes, until the stop is confirmed (UX-03).
  useUnsavedChanges(date !== meta.currentDate)
  const [busy, setBusy] = useState(false)
  // A problem with the date (none chosen, or one the server refuses as outside the start date and today) is the date
  // field's: the field points at the message and takes focus. Any other failure takes focus itself (A11Y-07).
  const [error, setError] = useState<{ message: string; onDate: boolean } | null>(null)
  const id = useId()
  const errorId = `${id}-error`
  const dateField = useRef<HTMLInputElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const focusAfterRender = useFocusAfterRender()

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!isIsoDate(date)) {
      setError({ message: 'Choose a stop date.', onDate: true })
      focusAfterRender(() => dateField.current)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ stoppedDate: string; message: string }>(`/interventions/${encodeURIComponent(iv.id)}/stop`, { body: { stoppedDate: date } })
      toast(r.message)
      onDone()
    } catch (err) {
      const onDate = err instanceof ApiError && err.status === 400
      setError({ message: err instanceof ApiError ? err.message : 'The intervention could not be stopped. Try again.', onDate })
      setBusy(false)
      focusAfterRender(() => (onDate ? dateField : errorRef).current)
    }
  }

  return (
    <Card className="mb-8 p-5 motion-drop sm:p-6">
      <form onSubmit={submit} noValidate>
        <h2 className="font-serif text-xl font-semibold leading-tight text-ink">Stop this intervention</h2>
        <p className="mt-1 max-w-2xl text-sm text-ink-soft">
          Check-ins end on the stop date, and the result becomes Stopped with the next step &ldquo;Discontinue, as the team chose&rdquo;. A stop can be undone only until the next quarter is added.
        </p>
        <label className={cx(fieldClass, 'mt-4 w-full sm:w-56')}>
          Stop date
          <input
            ref={dateField}
            type="date"
            required
            value={date}
            min={iv.startDate}
            max={meta.currentDate}
            onChange={(e) => setDate(e.target.value)}
            className={inputClass}
            // "false" until the form shows a message, so a native constraint never reads as an error first (D197).
            aria-invalid={!!error?.onDate}
            aria-describedby={error?.onDate ? errorId : undefined}
          />
        </label>
        <FormError id={errorId} ref={errorRef} message={error?.message} className="mt-4" />
        <div className="mt-5 flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={busy}>
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />}
            Confirm stop
          </Button>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Keep it running
          </Button>
        </div>
      </form>
    </Card>
  )
}

/**
 * H4: Undo the stop, on the Stopped result for as long as the server allows it (until the next quarter is added), never
 * in the toast (WCAG 2.2.1). It asks first, as Loopy's card does; Keep it stopped (or Escape) goes back to the button.
 */
function UndoStop({ iv, team, note, onDone }: { iv: ShownIntervention; team: string; note: string; onDone: () => void }) {
  const toast = useToast()
  const id = useId()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const button = useRef<HTMLButtonElement>(null)
  const confirm = useRef<HTMLButtonElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)
  const focusAfterRender = useFocusAfterRender()
  useFocusHandoff(asking, { onOpen: confirm, onClose: button })
  const what = `${iv.typeLabel} on ${team}`

  const undo = async () => {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const r = await api<{ message: string }>(`/interventions/${encodeURIComponent(iv.id)}/stop/undo`, { body: {} })
      toast(r.message)
      onDone()
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'The stop could not be undone. Try again.')
      setBusy(false)
      // Undo the stop was busy, so focus fell to the page: the message takes it (A11Y-07).
      focusAfterRender(() => errorRef.current)
    }
  }

  if (!asking)
    return (
      <button ref={button} type="button" onClick={() => setAsking(true)} className={cx('inline-flex min-h-6 items-center text-left', TEXT_ACTION)}>
        Undo the stop: {what}
      </button>
    )
  return (
    <div
      role="group"
      aria-labelledby={`${id}-question`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.nativeEvent.isComposing || busy) return
        e.preventDefault()
        setAsking(false)
      }}
      className="border-l-3 border-caution bg-caution-tint px-4 py-3 motion-drop"
    >
      <p id={`${id}-question`} className="break-words text-sm font-semibold text-ink">
        Undo the stop on <span translate="no">{iv.id}</span>, {what}?
      </p>
      <p id={`${id}-means`} className="mt-1 text-pretty text-sm text-ink">
        {note}
      </p>
      <FormError ref={errorRef} message={error} className="mt-3 bg-canvas" />
      <div className="mt-3 flex flex-wrap gap-3">
        <Button ref={confirm} size="sm" onClick={() => void undo()} disabled={busy} aria-describedby={`${id}-means`}>
          {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />}
          Undo the stop
        </Button>
        <Button variant="secondary" size="sm" onClick={() => setAsking(false)} disabled={busy}>
          Keep it stopped
        </Button>
      </div>
    </div>
  )
}
