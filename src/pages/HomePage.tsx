import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { ChevronDown, EyeOff, X } from 'lucide-react'
import { ATTENTION_KINDS, attentionLink } from '../../shared/attention'
import type { DashboardDto, FirstRunStep, ShownAssessment, ShownIntervention, StartHereDto, TeamDashboardDto, UnitDashboardDto } from '../types'
import { useApi } from '../lib/api'
import { formatShortDate, pct, plural } from '../lib/format'
import { track, useTrack } from '../lib/metrics'
import { wholeDates } from '../lib/wholeDates'
import { useAuth } from '../components/layout/AuthContext'
import { Button, ButtonLink, Card, CardHeader, Chip, Container, cx, PageHeader, RAIL_GRID, StatTile, TextLink, useEdgeFade } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { ConfidenceMeter, VerdictBadge } from '../components/ui/verdict'

type TeamRow = TeamDashboardDto['rows'][number]
type Notice = TeamDashboardDto['notices'][number]
type Unit = UnitDashboardDto['units'][number]


/** Home (FR-13): notices, latest results and the team dashboard; leaders see units only. */
export default function HomePage() {
  const state = useApi<DashboardDto>('/dashboard', { live: true })
  return (
    <Loadable state={state} skeleton label="Loading your home">
      {(d) => (d.kind === 'units' ? <LeaderHome d={d} /> : <WorkHome d={d} />)}
    </Loadable>
  )
}

// ---------------------------------------------------------------- HR business partners and managers

function WorkHome({ d }: { d: TeamDashboardDto }) {
  const { user, meta } = useAuth()
  const isHrbp = user.role === 'hrbp'
  const paused = meta.modes.pauseVerdicts || d.recent.some((r) => r.assessment.paused)
  return (
    <>
      <Container>
        {/* A one-word kicker, as Gallup's are; the scope, which can name four units, is a quiet line under the lede (CNT-05).
            Ask Loopy (D170) sits by the title, secondary beside the header's solid Log intervention (UX-25, D166, D193). */}
        <PageHeader
          eyebrow="Home"
          title={isHrbp ? 'Interventions across your units' : 'Your teams’ interventions'}
          description={
            <>
              Verdicts and follow-through as of the <span className="whitespace-nowrap">{d.latestQuarter}</span> results.
              {/* text-pretty even where the lede is balanced (640 px up): balancing this list of units split a name. */}
              <span className="mt-1 block text-pretty text-sm font-normal text-muted">{user.scope}</span>
            </>
          }
          actions={
            user.canAsk ? (
              <ButtonLink to="/ask" variant="secondary">
                Ask Loopy
              </ButtonLink>
            ) : undefined
          }
        />
        {d.startHere && <StartHere example={d.startHere} />}
        <KpiTiles d={d} paused={paused} />
      </Container>
      {/* Needs attention takes the shared side column (D184). */}
      <Container className={cx('grid grid-cols-1 gap-8 pt-14 lg:items-start', RAIL_GRID)}>
        <LatestResults recent={d.recent} />
        <NeedsAttention notices={d.notices} />
      </Container>
      <Container>
        <TeamTable d={d} />
      </Container>
    </>
  )
}

// Remembered per person in this browser (not per role, unlike Ask's open conversation), so one dismissal holds in every
// demo role (D35).
const startHereKey = (userId: number) => `impactloop.home.start-here.${userId}`

function startHereDismissed(key: string) {
  try {
    return window.localStorage.getItem(key) === 'dismissed'
  } catch {
    return false
  }
}

/**
 * First-run path (R-08): the PRD's flagship example, from its verdict to Ask (question typed in, not sent) and Log.
 * The server picks the example inside the user's scope; a step shows only when this role can open its screen.
 */
function StartHere({ example }: { example: StartHereDto }) {
  const { user } = useAuth()
  const key = startHereKey(user.id)
  const [dismissed, setDismissed] = useState(() => startHereDismissed(key))
  const ref = useRef<HTMLElement>(null)
  const steps: { label: string; to: string; link: string; step: FirstRunStep }[] = []
  if (user.screens.includes('interventions')) steps.push({ label: 'See a verdict', to: `/interventions/${example.interventionId}`, link: `${example.typeLabel} on ${example.teamName}`, step: 'verdict' })
  if (user.canAsk) steps.push({ label: 'Ask about it', to: `/ask?q=${encodeURIComponent(example.question)}`, link: `“${example.question}”`, step: 'ask' })
  if (user.screens.includes('log')) steps.push({ label: 'Log your own', to: '/log', link: 'Log intervention', step: 'log' })
  const hidden = dismissed || steps.length === 0
  // R-11: how far newcomers follow the card: once each time Home shows it, then its links and the dismissal.
  useTrack(hidden ? null : { event: 'first_run_step', step: 'shown' })
  if (hidden) return null
  const dismiss = () => {
    track({ event: 'first_run_step', step: 'dismissed' })
    // Keyboard users keep their place: focus moves to the first link after the card.
    ref.current?.nextElementSibling?.querySelector<HTMLElement>('a, button')?.focus()
    setDismissed(true)
    try {
      window.localStorage.setItem(key, 'dismissed')
    } catch {
      // Storage blocked: the card stays hidden until the page loads again.
    }
  }
  return (
    <section ref={ref} aria-label="Start here" className="mb-10 border-l-3 border-l-brand bg-brand-tint px-5 py-4 sm:px-6">
      <div className="flex items-start justify-between gap-4">
        <p className="text-xs font-semibold text-muted">Start here</p>
        {/* Pulled out by its 12 px side padding and up 8 px, so its label ends on the content edge, level with the Start
            here line, as the other cards' top-right controls sit; the target stays 32 px. */}
        <Button variant="ghost" size="sm" onClick={dismiss} className="-mr-3 -mt-2 shrink-0">
          <X className="h-4 w-4" aria-hidden /> <span className="sr-only sm:not-sr-only">Dismiss</span>
        </Button>
      </div>
      <ol className="mt-2 grid grid-cols-1 gap-x-8 gap-y-4 lg:grid-cols-3">
        {steps.map((s, i) => (
          <li key={s.to} className="flex gap-3">
            <span className="font-serif text-lg font-semibold leading-5 text-ink-soft" aria-hidden>
              {i + 1}
            </span>
            <span className="min-w-0">
              <span className="block text-sm leading-5 text-ink-soft">{s.label}</span>
              <TextLink to={s.to} className="mt-0.5" onClick={() => track({ event: 'first_run_step', step: s.step })}>
                {s.link}
              </TextLink>
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}

// Items list in the order of their reasons, overdue check-ins first, as the shared rule names them (UX-13).
const NOTICE_ORDER: readonly string[] = ATTENTION_KINDS
const NOTICE_LIMIT = 5
const noticeRank = (kind: string) => {
  const i = NOTICE_ORDER.indexOf(kind)
  return i === -1 ? NOTICE_ORDER.length : i
}

function NeedsAttention({ notices }: { notices: Notice[] }) {
  const { user } = useAuth()
  const [showAll, setShowAll] = useState(false)
  const sorted = [...notices].sort((a, b) => noticeRank(a.kind) - noticeRank(b.kind))
  const shown = showAll ? sorted : sorted.slice(0, NOTICE_LIMIT)
  // A notice whose screen this role cannot open (managers cannot open the menu) links to its intervention instead.
  const href = (n: Notice) => attentionLink(n, user.screens)
  return (
    <Card>
      {/* "Notices" belongs to the bell; these are items, as on the Interventions "Needs attention" tab (R-04). The count takes
          the action slot, as Recent interventions' link does, so the two headers side by side line up (D193). */}
      <CardHeader title="Needs attention" action={<span className="text-xs font-semibold text-muted">{plural(sorted.length, 'item')}</span>} />
      {sorted.length === 0 ? (
        <EmptyState
          className="m-6"
          title="Nothing needs attention"
          text="No overdue check-ins, interventions not carried out, or uncategorized “Other” entries right now."
          action={user.screens.includes('checkins') ? <TextLink to="/check-ins">See upcoming check-ins</TextLink> : undefined}
        />
      ) : (
        <ul className="divide-y divide-line">
          {shown.map((n) => (
            <li key={`${n.kind}-${n.interventionId}`}>
              <Link to={href(n)} className="block px-6 py-4 text-ink no-underline hover:bg-surface hover:no-underline active:bg-surface">
                <span className="block text-sm font-semibold">{n.title}</span>
                <span className="mt-0.5 block text-sm leading-snug text-ink-soft">{wholeDates(n.text)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {sorted.length > NOTICE_LIMIT && (
        <div className="border-t border-line px-3 py-2">
          <Button variant="ghost" size="sm" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
            {showAll ? 'Show fewer' : `Show ${sorted.length - NOTICE_LIMIT} more`}
            <ChevronDown className={showAll ? 'h-4 w-4 rotate-180 transition-transform' : 'h-4 w-4 transition-transform'} aria-hidden />
          </Button>
        </div>
      )}
    </Card>
  )
}

function LatestResults({ recent }: { recent: ShownIntervention[] }) {
  const { user } = useAuth()
  return (
    <Card>
      <CardHeader title="Recent interventions" action={<TextLink to="/interventions">All interventions</TextLink>} />
      {recent.length === 0 ? (
        <EmptyState
          className="m-6"
          title="No results yet"
          text="Verdicts and early results appear here once an intervention has survey data from after its start."
          // Secondary, beside the header's Log intervention, which is solid teal on every screen (UX-25, D166).
          action={user.screens.includes('log') ? <ButtonLink to="/log" variant="secondary" size="sm">Log intervention</ButtonLink> : undefined}
        />
      ) : (
        <ul className="divide-y divide-line">
          {recent.map((iv) => (
            <ResultRow key={iv.id} iv={iv} />
          ))}
        </ul>
      )}
    </Card>
  )
}

function ResultRow({ iv }: { iv: ShownIntervention }) {
  const a = iv.assessment
  return (
    <li>
      {/* Three lines a row: what and where, the verdict with its confidence, the next step. The tier stays on the verdict views (D193). */}
      <Link to={`/interventions/${iv.id}`} className="block px-6 py-4 text-ink no-underline hover:bg-surface hover:no-underline active:bg-surface">
        <p className="break-words text-sm font-semibold">
          {iv.typeLabel} · {iv.teamName}
        </p>
        {/* On a phone the confidence always sits under the verdict, so every row keeps one shape. */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 max-sm:flex-col max-sm:items-start">
          <VerdictBadge a={a} />
          {a.confidence ? (
            <ConfidenceMeter confidence={a.confidence} size="sm" />
          ) : (
            a.earliestVerdictDate && <span className="tabular text-xs text-muted">Earliest verdict {formatShortDate(a.earliestVerdictDate)}</span>
          )}
        </div>
        <p className="mt-1.5 text-sm text-ink-soft">Next step: {a.nextStep}</p>
      </Link>
    </li>
  )
}

function KpiTiles({ d, paused }: { d: TeamDashboardDto; paused: boolean }) {
  const k = d.kpis
  return (
    <div className="grid grid-cols-1 gap-8 sm:grid-cols-3">
      {paused ? (
        <StatTile label="Interventions logged" value={k.interventions} sub={`${k.active} active; verdicts are paused by reviewers`} link="/interventions" linkText="View interventions" />
      ) : (
        // The link opens exactly the improvements counted here, the candidates to expand (R-03).
        <StatTile
          label="Verdicts available"
          value={k.verdicts}
          sub={`${k.improvements} with a meaningful improvement, from ${plural(k.interventions, 'intervention')} logged`}
          link={k.improvements > 0 ? `/interventions?result=${encodeURIComponent('Meaningful improvement')}` : '/interventions?view=verdicts'}
          linkText={k.improvements > 0 ? `View the ${plural(k.improvements, 'improvement')}` : 'View interventions'}
        />
      )}
      <StatTile
        label="Check-ins on time"
        value={k.onTimeShare === null ? <span className="text-3xl text-muted">None yet</span> : pct(k.onTimeShare)}
        sub={k.overdue > 0 ? `${plural(k.overdue, 'check-in')} overdue` : 'No check-ins overdue'}
        link="/check-ins"
        linkText="Record check-ins"
      />
      <StatTile
        label="Logged since annual survey"
        value={
          <>
            {k.loggedSinceAnnual}
            <span className="text-3xl text-muted"> / {k.teams}</span>
          </>
        }
        sub={
          <>
            Teams · <span className="whitespace-nowrap">{d.latestAnnualSurvey}</span> survey
          </>
        }
        // The dashboard below shows which teams these are, in its Logging column (R-03).
        link={`#${DASHBOARD_ID}`}
        linkText="See logging by team"
      />
    </div>
  )
}

const DASHBOARD_ID = 'intervention-dashboard'
/** A link to one team's row (P7), such as #team-C: exact, so Team CC is never marked with it. */
const TEAM_HASH = /^#team-([A-Z]{1,2})$/

/** FR-13 team dashboard: alphabetical, never sortable, ranked or scored. Open by default for small scopes. */
function TeamTable({ d }: { d: TeamDashboardDto }) {
  const rows = d.rows
  // A link to #intervention-dashboard (the "Logged since annual survey" tile) opens the table and brings it into view;
  // one to #team-C also marks that team's row and puts focus on its link (P7), on every change of address.
  const ref = useRef<HTMLDetailsElement>(null)
  const { hash, key, pathname, search } = useLocation()
  const navigate = useNavigate()
  const asked = TEAM_HASH.exec(hash)?.[1]
  const marked = rows.some((r) => r.team.id === asked) ? asked : undefined
  useEffect(() => {
    const table = ref.current
    if (!table) return
    // A team the dashboard does not list leaves the address, with no mark and no message (D77).
    if (asked && !marked) return void navigate({ pathname, search }, { replace: true, preventScrollReset: true })
    if (hash !== `#${DASHBOARD_ID}` && !marked) return
    table.open = true
    const row = marked ? table.querySelector<HTMLElement>('tr[data-highlight]') : null
    ;(row ?? table).scrollIntoView({ block: row ? 'center' : 'start' })
    ;(row?.querySelector('a') ?? table.querySelector('summary'))?.focus({ preventScroll: true })
  }, [hash, key])
  const boxRef = useRef<HTMLDivElement>(null)
  const [fade] = useEdgeFade(boxRef, 'end')
  return (
    <>
      {/* The dashboard's heading sits outside the summary, whose content is read as one button, so heading navigation
          still finds the table (A11Y-05). */}
      <h2 className="sr-only">Intervention dashboard</h2>
      <details ref={ref} id={DASHBOARD_ID} open={rows.length <= 6} className="group mt-14 border border-line bg-canvas">
        <summary className="flex cursor-pointer list-none items-start justify-between gap-4 px-6 py-4 transition-colors hover:bg-surface active:bg-surface max-sm:relative [&::-webkit-details-marker]:hidden">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            {/* One wrapping line, as the other disclosures' summaries (D193). On a phone the control sits in the corner beside
                the title only, so the note takes the full width below; the space keeps the two apart in the summary's text. */}
            <span className="text-balance font-serif text-xl font-semibold leading-tight text-ink max-sm:pr-16">Intervention dashboard</span>{' '}
            <span className="text-pretty text-sm text-muted max-sm:basis-full">{plural(rows.length, 'team')}, A to Z · never ranked or scored</span>
          </span>
          {/* The chevron turns as Needs attention's "Show more" does, so the two disclosures read alike. */}
          <span className="mt-1 inline-flex shrink-0 items-center gap-1 text-2xs font-medium uppercase tracking-kicker text-brand-strong max-sm:absolute max-sm:right-6 max-sm:top-4">
            <span className="group-open:hidden">Show</span>
            <span className="hidden group-open:inline">Hide</span>
            <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
          </span>
        </summary>
        {rows.length === 0 ? (
          <EmptyState className="m-6" title="No teams in your scope" text="Your account has no teams assigned yet. Ask an administrator to assign your teams." />
        ) : (
          // While more columns wait out of view, the box's right edge fades, the cue DESIGN's table recipe gives a table
          // that scrolls; only that edge fades, as the pinned Team column holds the left. Print runs no script, so the fade
          // the screen last showed is dropped there.
          <div ref={boxRef} style={fade} className="overflow-x-auto max-[60rem]:scroll-pl-36 print:mask-none!">
            <table className="w-full min-w-4xl text-left text-sm">
              <caption className="sr-only">Intervention dashboard</caption>
              <thead className="border-b border-ink align-bottom text-xs text-ink">
                <tr>
                  {/* Where the table scrolls (below about 946 px: its 896 px minimum, the gutters and the frame), the
                      Team column stays pinned at 144 px with an edge hairline, as DESIGN's table recipe has it, so a row
                      never loses its name; a link that takes keyboard focus scrolls clear of it (useEdgeFade), never under it. */}
                  <th scope="col" className="px-6 py-3 font-semibold max-[60rem]:sticky max-[60rem]:left-0 max-[60rem]:z-1 max-[60rem]:w-36 max-[60rem]:bg-canvas max-[60rem]:shadow-edge-r">
                    Team
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Interventions
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Completion
                  </th>
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Latest verdict
                  </th>
                  {/* FR-13's logging completeness, both parts, with the survey named once here rather than on every row (D193). */}
                  <th scope="col" className="px-3 py-3 font-semibold">
                    Logging since <span className="whitespace-nowrap">{d.latestAnnualSurvey}</span> survey
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-semibold">
                    Check-ins on time
                  </th>
                  <th scope="col" className="px-6 py-3 text-right font-semibold">
                    Overdue
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((row) => (
                  <TeamRowView key={row.team.id} row={row} marked={row.team.id === marked} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </>
  )
}

function TeamRowView({ row, marked }: { row: TeamRow; marked: boolean }) {
  const { team, latest } = row
  return (
    // A marked row (P7) takes the row marks of Check-ins and Menu (D39): the brand bar and the tint.
    <tr data-highlight={marked || undefined} aria-current={marked || undefined} className={cx('group/row align-top', marked ? 'bg-brand-tint' : 'hover:bg-surface active:bg-surface')}>
      <th
        scope="row"
        className={cx(
          'py-3 text-left font-normal max-[60rem]:sticky max-[60rem]:left-0 max-[60rem]:z-1 max-[60rem]:w-36 max-[60rem]:shadow-edge-r',
          marked ? 'border-l-3 border-l-brand pl-5.25 pr-6 max-[60rem]:bg-brand-tint' : 'px-6 max-[60rem]:bg-canvas max-[60rem]:group-hover/row:bg-surface max-[60rem]:group-active/row:bg-surface',
        )}
      >
        <Link to={`/teams/${team.id}`} className="font-semibold">
          {team.name}
        </Link>
        <span className="block text-xs text-muted">
          {team.unitName} · {team.function}
        </span>
        {team.suppressed && (
          <span className="mt-0.5 flex items-center gap-1 text-xs text-muted">
            <EyeOff className="h-3 w-3 shrink-0" aria-hidden /> Below the privacy minimum
          </span>
        )}
      </th>
      {latest ? (
        <>
          <td className="px-3 py-3">
            {row.interventions.map((iv) => (
              // The first link's text starts on the row's first line (pulled up by its own 4 px padding, so every link keeps
              // a 28 px target, WCAG 2.5.8); stacked links keep 8 px between them, so a name that wraps still reads as one.
              <Link key={iv.id} to={`/interventions/${iv.id}`} className="block py-1 text-sm first:-mt-1">
                {iv.typeLabel}
              </Link>
            ))}
          </td>
          {/* Short values stay on one line, as on the Data guide (G3): the table scrolls below about 946 px anyway. */}
          <td className="whitespace-nowrap px-3 py-3 text-ink">{latest.status === 'Stopped' ? 'Stopped' : latest.completion}</td>
          <td className="px-3 py-3">
            <LatestBadge latest={latest} />
          </td>
        </>
      ) : (
        <td colSpan={3} className="px-3 py-3 text-ink">
          No interventions logged
        </td>
      )}
      <td className="whitespace-nowrap px-3 py-3 text-ink">{row.loggedSinceAnnual ? 'Yes' : 'No'}</td>
      <td className="tabular whitespace-nowrap px-3 py-3 text-right text-ink">{row.onTimeShare === null ? <span className="text-muted">None yet</span> : pct(row.onTimeShare)}</td>
      <td className="tabular px-6 py-3 text-right">{row.overdue > 0 ? <Chip tone="caution">{row.overdue}</Chip> : <span className="text-muted">0</span>}</td>
    </tr>
  )
}

/** Dashboard rows carry only the badge fields of the latest assessment, which is all VerdictBadge reads. */
function LatestBadge({ latest }: { latest: NonNullable<TeamRow['latest']> }) {
  const a: Pick<ShownAssessment, 'state' | 'label' | 'stateLabel'> = { state: latest.state, label: latest.label ?? undefined, stateLabel: latest.stateLabel }
  return <VerdictBadge a={a as ShownAssessment} size="sm" />
}

// ---------------------------------------------------------------- leaders: units only

function LeaderHome({ d }: { d: UnitDashboardDto }) {
  const { user } = useAuth()
  return (
    <Container>
      {/* The leader's one action, the summary, by the title (D193). */}
      <PageHeader
        eyebrow="Home"
        title="Engagement interventions by unit"
        description={
          <>
            Follow-through by unit as of <span className="whitespace-nowrap">{d.latestQuarter}</span>; each figure covers <span className="whitespace-nowrap">at least 4 teams</span>.
          </>
        }
        actions={user.screens.includes('summary') ? <ButtonLink to="/summary">Read the summary</ButtonLink> : undefined}
      />
      {d.units.length === 0 ? (
        <EmptyState title="No units to show" text="No units are assigned to your account yet. Ask an administrator to add them." />
      ) : (
        <div className="grid grid-cols-1 gap-12 lg:grid-cols-2">
          {d.units.map((u) => (
            <UnitCard key={u.unitId} u={u} />
          ))}
        </div>
      )}
    </Container>
  )
}

function UnitCard({ u }: { u: Unit }) {
  const noneYet = <span className="whitespace-nowrap text-lg text-muted sm:text-3xl">None yet</span>
  return (
    // An open section under a thin rule, as Gallup Access sets its key numbers: no box around ruled numbers.
    <section>
      <h2 className="font-serif text-2xl leading-tight">{u.unitName}</h2>
      {u.teamsWithInterventions === null ? (
        <div className="mt-6 flex items-start gap-3 bg-surface p-4">
          <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
          <p className="text-sm text-ink-soft">
            <span className="font-semibold text-ink">Not shown:</span> fewer than 4 of its {u.teams} teams have an intervention logged.
          </p>
        </div>
      ) : (
        // Three figures a unit, side by side on every screen, so a phone reads each unit as one row rather than a column
        // of twelve display numbers.
        <div className="mt-6 grid grid-cols-3 gap-x-4 sm:gap-x-6">
          <StatTile compact label="Teams" value={u.teamsWithInterventions} sub={`of ${u.teams} with an intervention logged`} />
          <StatTile compact label="Check-ins on time" value={u.onTimeShare === null ? noneYet : pct(u.onTimeShare)} sub={u.onTimeShare === null ? 'No check-ins recorded yet' : 'of recorded check-ins'} />
          <StatTile
            compact
            label="Carried out"
            value={u.carriedOutShare === null ? noneYet : pct(u.carriedOutShare)}
            sub={u.carriedOutShare === null ? 'No interventions assessed yet' : 'of assessed interventions'}
          />
        </div>
      )}
    </section>
  )
}
