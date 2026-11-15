import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { measureName, type LibraryDto, type ShownIntervention, type TeamResultsDto, type TrendPoint } from '../types'
import { useApi } from '../lib/api'
import { formatChange, formatShortDate } from '../lib/format'
import { logLink } from '../lib/logLink'
import { useWide } from '../lib/media'
import { useUrlChoice } from '../lib/urlState'
import { useAuth } from '../components/layout/AuthContext'
import { ButtonLink, Card, CardHeader, Container, cx, Eyebrow, RAIL_GRID, ScrollRegion, SuppressedPanel, Tabs, TEXT_ACTION, TextLink, tabPanelProps } from '../components/ui/primitives'
import { EmptyState, ErrorState, Loadable, LoadingState } from '../components/ui/states'
import { NotAvailable } from '../components/layout/RoleGate'
import NotFoundPage from './NotFoundPage'
import { DiscussionQuestions, VerdictBadge } from '../components/ui/verdict'
import { TrendChart } from '../components/charts/charts'
import { KICKOFF_TEXT } from '../../shared/briefing'

/** Weekly operational trends show the most recent half year. */
const WEEKS_SHOWN = 26

/** FR-15: one team's latest results for the State of the Team conversation. Descriptive only. */
export default function TeamResultsPage() {
  const { id = '' } = useParams()
  // Keyed by id: another team's numbers never show while this team loads.
  return <TeamLoader key={id} id={id} />
}

function TeamLoader({ id }: { id: string }) {
  const state = useApi<TeamResultsDto>(`/teams/${encodeURIComponent(id)}`, { live: true })
  // A team that does not exist, or one outside the scope, gets Page not found or Not available, as the server answers its
  // address (E2E-04).
  if (state.error?.status === 404) return <NotFoundPage />
  if (state.error?.status === 403) return <NotAvailable reason={state.error.message} />
  return (
    <Loadable state={state} skeleton="crumb" label="Loading team results">
      {(r) => <TeamResults r={r} />}
    </Loadable>
  )
}

function TeamResults({ r }: { r: TeamResultsDto }) {
  const { user } = useAuth()
  const t = r.team
  // The current focus item comes from the team's latest active intervention.
  const focusIv = r.interventions.filter((x) => x.status === 'Active').sort((x, y) => y.startDate.localeCompare(x.startDate))[0]
  // Each card is built once, and the layout for the screen's width places it (A11Y-08).
  const wide = useWide()

  return (
    <Container>
      <nav aria-label="Breadcrumb" className="pt-8 text-sm text-muted">
        {/* An ordered list, so the trail reads as steps in order (D197, breadcrumbs); the chevron stays decorative. */}
        <ol className="flex items-center gap-1.5">
          <li className="flex">
            <Link to="/teams" className="inline-flex min-h-6 items-center">
              Team results
            </Link>
          </li>
          <li className="flex items-center gap-1.5">
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            <span aria-current="page">{t.name}</span>
          </li>
        </ol>
      </nav>
      {/* Below the privacy minimum the page is one 768 px column, so the actions end where the content does (D193). */}
      <header className={cx('flex flex-wrap items-end justify-between gap-6 pb-8 pt-4', t.suppressed && 'max-w-3xl')}>
        <div className="min-w-0 max-w-3xl">
          <Eyebrow tone="brand">{t.suppressed ? t.function : `${t.function} · ${t.members} members`}</Eyebrow>
          <h1 className="mt-2 font-serif text-3xl leading-display sm:text-4xl">{t.name}</h1>
          {!t.suppressed && <p className="mt-3 max-w-2xl text-pretty text-lg font-light text-ink sm:text-balance">{r.latestQuarter} results for the State of the Team conversation.</p>}
        </div>
        {/* The page's actions by its title (D193); with no interventions yet, the list's empty state carries Log. Logging
            from here starts with this team chosen (R-12), and its label names the team, as Loopy's does, apart from the
            header's blank form. The review brief sits on Interventions, where next steps show (E1, D39): FR-15 keeps them
            off this page. */}
        {r.interventions.length > 0 && (
          <div className="no-print flex flex-wrap items-center gap-3">
            {user.screens.includes('log') && (
              <ButtonLink to={logLink({ team: t.id })} variant="secondary">
                {KICKOFF_TEXT.logFor(t.name)}
              </ButtonLink>
            )}
            <TextLink to={`/interventions?team=${t.id}&view=review`}>Open {t.name}’s review brief</TextLink>
          </div>
        )}
      </header>

      {t.suppressed ? (
        <div className="max-w-3xl space-y-8">
          <SuppressedPanel teamName={t.name} />
          <InterventionList r={r} />
          {focusIv && <TeamDiscussion iv={focusIv} />}
        </div>
      ) : wide ? (
        // Wider screens keep two columns, the items and beside them the key numbers, interventions and discussion
        // questions, with the trends at full width under both (D193).
        <>
          <div className={cx('flex flex-col gap-8 lg:grid lg:items-start', RAIL_GRID)}>
            <ItemsCard r={r} focusIv={focusIv} />
            <div className="space-y-8">
              <OutcomesCard r={r} />
              <InterventionList r={r} />
              {focusIv && <TeamDiscussion iv={focusIv} />}
            </div>
          </div>
          <div className="mt-8">
            <Trends r={r} />
          </div>
        </>
      ) : (
        // Phones read one column in the order shown, which Tab and screen readers follow too (A11Y-08): engagement and
        // outcomes first, then the items, the interventions, the discussion questions and the trends.
        <div className="flex flex-col gap-8">
          <OutcomesCard r={r} />
          <ItemsCard r={r} focusIv={focusIv} />
          <InterventionList r={r} />
          {focusIv && <TeamDiscussion iv={focusIv} />}
          <Trends r={r} />
        </div>
      )}
    </Container>
  )
}

/**
 * A collapsed card for secondary detail, its summary one line: the title and a short muted meta, as on an intervention's
 * page (D193). `lazy` mounts the content only while open (charts need a visible size). Its title is also a heading for
 * screen readers, outside the summary, whose content is read as one button, so heading navigation finds the section
 * (A11Y-05).
 */
function Disclosure({
  title,
  meta,
  children,
  onOpen,
  lazy = false,
  defaultOpen = false,
  id,
  ref,
}: {
  title: string
  meta?: ReactNode
  children: ReactNode
  onOpen?: () => void
  lazy?: boolean
  defaultOpen?: boolean
  id?: string
  ref?: Ref<HTMLDetailsElement>
}) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <>
      <h2 className="sr-only">{title}</h2>
      <details
        ref={ref}
        id={id}
        open={defaultOpen || undefined}
        className="group border border-line bg-canvas"
        onToggle={(e) => {
          const isOpen = e.currentTarget.open
          setOpen(isOpen)
          if (isOpen) onOpen?.()
        }}
      >
        <summary className="flex cursor-pointer list-none items-start justify-between gap-4 px-6 py-4 transition-colors hover:bg-surface active:bg-surface [&::-webkit-details-marker]:hidden">
          {/* As on an intervention's page (D193): the space keeps the title and meta apart in the summary's text; between
              flex items it takes no room. */}
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
            <span className="font-serif text-lg font-semibold leading-tight text-ink">{title}</span>{' '}
            {meta && <span className="text-sm text-muted">{meta}</span>}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 self-center text-muted transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="border-t border-line px-6 py-4">{!lazy || open ? children : null}</div>
      </details>
    </>
  )
}

const fixed = (v: number | null, decimals: number, suffix = '') => (v === null ? null : `${v.toFixed(decimals)}${suffix}`)
const unitSuffix = (unit: string) => (unit === 'pp' ? '%' : '')

// ---------------------------------------------------------------- engagement and outcomes

function OutcomesCard({ r }: { r: TeamResultsDto }) {
  return (
    // The team's key numbers in the key-number style: a 3 px ink rule over open white, no box.
    <Card className="border-x-0 border-b-0 border-t-3 border-t-ink pt-4">
      <p className="mb-3 text-xs font-semibold text-muted">Engagement and outcomes</p>
      {/* From 768 px to lg the card spans the page, so its rows pair up in two columns, each label near its value. */}
      <dl className="divide-y divide-line md:max-lg:grid md:max-lg:grid-cols-2 md:max-lg:gap-x-10 md:max-lg:divide-y-0">
        <Metric label="Engagement score" value={fixed(r.engagement.value, 2)} company={fixed(r.engagement.company, 2)} />
        <Metric label={measureName('Q00')} sub={`${r.q00.quarter} annual survey`} value={fixed(r.q00.value, 2)} company={fixed(r.q00.company, 2)} />
        {r.outcomes.map((o) => (
          <Metric key={o.id} label={o.name} value={fixed(o.latest, o.decimals, unitSuffix(o.unit))} company={fixed(o.company, o.decimals, unitSuffix(o.unit))} />
        ))}
      </dl>
      <p className="mt-1 border-t border-line pt-3 text-sm text-ink-soft md:max-lg:mt-0 md:max-lg:border-t-0">
        Response rate <span className="tabular font-semibold text-ink">{r.responseRate === null ? 'not reportable' : `${Math.round(r.responseRate)}%`}</span>, a data-quality signal only.
      </p>
    </Card>
  )
}

function Metric({ label, sub, value, company }: { label: string; sub?: string; value: string | null; company: string | null }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3 md:max-lg:border-b md:max-lg:border-line">
      <dt className="text-sm text-ink-soft">
        {label}
        {sub && <span className="block text-xs text-muted">{sub}</span>}
      </dt>
      <dd className="tabular text-right">
        {value === null ? <span className="text-sm text-muted">Not reportable</span> : <span className="tabular font-serif text-2xl font-semibold leading-none text-ink">{value}</span>}
        {/* A fixed-width column, kept even when there is no company figure, so every value shares one right edge (CNT-07). */}
        <span className="ml-1.5 inline-block w-24 whitespace-nowrap text-left text-xs text-muted">{company !== null && `company ${company}`}</span>
      </dd>
    </div>
  )
}

// ---------------------------------------------------------------- the 12 items

function ItemsCard({ r, focusIv }: { r: TeamResultsDto; focusIv?: ShownIntervention }) {
  const { meta } = useAuth()
  const levels = [...new Set(r.items.map((i) => i.level))]
  return (
    // The card's width, not the window's, sets how closely the table packs (K14): below 384 px (a 390 px phone) its columns
    // sit 8 px apart instead of 16, and below 288 px (a 320 px phone) its edges are 12 px instead of 16, its headers may
    // hyphenate ("Team aver-age") and a foundation mark may take the next line, so all four columns fit with the same
    // words and type. Where they still do not fit, the box scrolls, takes a tab stop and fades at the edge where Company
    // average waits (E2E-09); only a focus item holds a link.
    <Card className="@container">
      <CardHeader
        title="Item averages"
        className="border-b-transparent max-sm:px-4 @max-2xs:px-3"
        action={
          <span className="text-xs text-muted">
            <span className="text-brand-strong" aria-hidden>
              ●
            </span>{' '}
            Foundation item
          </span>
        }
      />
      <ScrollRegion label="Item averages">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Item averages</caption>
          <thead className="border-b border-ink text-xs text-ink @max-2xs:hyphens-auto">
            <tr>
              <th scope="col" className="py-2.5 pl-4 pr-2 font-semibold sm:pl-6 sm:pr-3 @max-sm:pr-1 @max-2xs:pl-3">
                Item
              </th>
              {/* From lg to xl the card shares the row with the rail, so the two average headers may take two lines and
                  leave the item names room; the Change header keeps its one line. */}
              <th scope="col" className="px-2 py-2.5 text-right font-semibold sm:max-lg:whitespace-nowrap xl:whitespace-nowrap sm:px-3 @max-sm:px-1">
                Team average
              </th>
              {/* Phones show "Change since" and the quarter alone, a line shorter in this narrow column; the column's name
                  keeps "(last quarter)" for screen readers (UX-02). */}
              <th scope="col" className="px-2 py-2.5 text-right font-semibold sm:whitespace-nowrap sm:px-3 @max-sm:px-1">
                Change since {r.previousQuarter} <span className="block max-sm:sr-only">(last quarter)</span>
              </th>
              <th scope="col" className="py-2.5 pl-2 pr-4 text-right font-semibold sm:max-lg:whitespace-nowrap xl:whitespace-nowrap sm:pl-3 sm:pr-6 @max-sm:pl-1 @max-2xs:pr-3">
                Company average
              </th>
            </tr>
          </thead>
          {levels.map((level) => (
            <tbody key={level} className="border-b border-line last:border-0">
              <tr>
                <th colSpan={4} scope="colgroup" className="bg-surface px-4 py-2 text-xs font-semibold text-ink sm:px-6 @max-2xs:px-3">
                  {level}
                </th>
              </tr>
              {r.items
                .filter((i) => i.level === level)
                .map((i) => {
                  const focus = i.id === focusIv?.focusItem
                  return (
                    <tr key={i.id} className="border-t border-line">
                      <th scope="row" className="py-2.5 pl-4 pr-2 text-left font-normal sm:pl-6 sm:pr-3 @max-sm:pr-1 @max-2xs:pl-3">
                        <span className="font-semibold text-ink">
                          <span translate="no">{i.id}</span> {i.name}
                        </span>
                        {/* Kept beside the name's last word, except in the narrowest card, where "Development" and its
                            mark are wider than the column and the mark takes the next line. */}
                        {i.foundation && (
                          <span className="ml-2 text-brand-strong @max-2xs:inline-block" role="img" aria-label="Foundation item" title="Foundation item">
                            ●
                          </span>
                        )}
                        {/* On its own line, so it never splits the item name. */}
                        {focus && <span className="block text-xs text-muted">Current focus item</span>}
                        {/* The focus item links to its intervention's result, so the change column and the verdict read side by side (R-07). */}
                        {focus && focusIv && (
                          <Link to={`/interventions/${focusIv.id}`} className="mt-1 flex min-h-6 w-fit items-center text-xs font-semibold sm:text-balance">
                            {focusIv.typeLabel} · {focusIv.assessment.stateLabel}
                          </Link>
                        )}
                      </th>
                      <td className="tabular px-2 py-2.5 text-right font-semibold text-ink sm:px-3 @max-sm:px-1">
                        {i.latest === null ? <span className="text-xs font-normal text-muted">Not reportable</span> : i.latest.toFixed(2)}
                      </td>
                      <td className="tabular px-2 py-2.5 text-right sm:px-3 @max-sm:px-1">
                        <ItemChange value={i.change} />
                      </td>
                      <td className="tabular py-2.5 pl-2 pr-4 text-right text-ink-soft sm:pl-3 sm:pr-6 @max-sm:pl-1 @max-2xs:pr-3">{i.company === null ? '—' : i.company.toFixed(2)}</td>
                    </tr>
                  )
                })}
            </tbody>
          ))}
        </table>
      </ScrollRegion>
      <div className="space-y-1 border-t border-line px-4 py-3 text-xs leading-relaxed text-muted sm:px-6 @max-2xs:px-3">
        {/* The change column compares with last quarter; verdicts pair seasons and, at Tier 3, compare with similar teams (PRD
            Section 7), said in a closed disclosure in Loopy's What I can do look, as on the playbook (D193). */}
        {r.interventions.length > 0 && (
          <details className="group">
            <summary className={cx(TEXT_ACTION, 'inline-flex min-h-6 cursor-pointer list-none items-center gap-1 max-sm:min-h-11 [&::-webkit-details-marker]:hidden')}>
              How verdicts compare
              <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            <p className="mt-1">Verdicts compare each after quarter with the same season&rsquo;s baseline quarter, and at Tier 3 with similar teams.</p>
          </details>
        )}
        <p>Item names abbreviate Gallup&rsquo;s Q12 items. {meta.gallupNotice}</p>
      </div>
    </Card>
  )
}

function ItemChange({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted">—</span>
  const v = Math.abs(value) < 0.005 ? 0 : value
  // The signed figure gives the direction, as in Gallup News change columns.
  return <span className="text-ink-soft">{formatChange(v, 2, '')}</span>
}

// ---------------------------------------------------------------- interventions and discussion (FR-14)

function InterventionList({ r }: { r: TeamResultsDto }) {
  const { user } = useAuth()
  const canLog = user.screens.includes('log')
  // Logging from a team's page starts with that team chosen (R-12).
  const logTo = logLink({ team: r.team.id })
  const rows = [...r.interventions].reverse()
  return (
    <Card>
      {/* With interventions, Log intervention and the review brief sit in the page header (D193). */}
      <CardHeader title="Interventions on this team" />
      {rows.length ? (
        <ul className="divide-y divide-line">
          {rows.map((iv) => (
            <li key={iv.id}>
              <Link to={`/interventions/${iv.id}`} className="block break-words px-6 py-4 text-ink no-underline hover:bg-surface hover:no-underline active:bg-surface">
                <p className="text-sm font-semibold">{iv.typeLabel}</p>
                <p className="text-xs text-muted">
                  Started {formatShortDate(iv.startDate)} · {iv.status}
                </p>
                {/* The chip alone: a tier shows on the verdict view, not in lists (D193). */}
                <div className="mt-2">
                  <VerdictBadge a={iv.assessment} size="sm" />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="p-6">
          <EmptyState
            title="No interventions logged yet"
            text={`Interventions logged for ${r.team.name} appear here with their results.`}
            action={
              canLog ? (
                <ButtonLink to={logTo} variant="secondary" size="sm">
                  Log intervention
                </ButtonLink>
              ) : undefined
            }
          />
        </div>
      )}
    </Card>
  )
}

function TeamDiscussion({ iv }: { iv: ShownIntervention }) {
  const { meta } = useAuth()
  const [opened, setOpened] = useState(false)
  const library = useApi<LibraryDto>(opened ? '/library' : null)
  const item = library.data?.items.find((i) => i.id === iv.focusItem)
  // P6: Loopy's team review scene links here with #discussion, which opens the questions for the current focus item and
  // brings them into view, as Home's #intervention-dashboard opens its table.
  const ref = useRef<HTMLDetailsElement>(null)
  const { hash, key } = useLocation()
  useEffect(() => {
    const el = ref.current
    if (hash !== '#discussion' || !el) return
    el.open = true
    el.scrollIntoView({ block: 'start' })
    el.querySelector('summary')?.focus({ preventScroll: true })
  }, [key])
  return (
    <Disclosure ref={ref} id="discussion" title="Discussion questions" meta={<span translate="no">{iv.focusItem}</span>} onOpen={() => setOpened(true)}>
      {library.error ? (
        <ErrorState error={library.error} onRetry={library.reload} />
      ) : !library.data ? (
        <LoadingState label="Loading discussion questions" className="py-2" />
      ) : item ? (
        <DiscussionQuestions
          discussion={{ item: { id: item.id, name: item.name, wording: item.wording }, paragraphs: item.discussion.slice(0, 3) }}
          reviewQuestions={meta.reviewQuestions}
          notice={meta.gallupNotice}
        />
      ) : (
        <EmptyState
          title="No discussion questions for this item"
          text="The reference library has no discussion questions for this focus item yet."
          action={<TextLink to="/library">Open the reference library</TextLink>}
        />
      )}
    </Disclosure>
  )
}

// ---------------------------------------------------------------- trends (FR-15)

interface Series {
  key: string
  label: string
  note?: string
  points: TrendPoint[]
  decimals: number
  suffix: string
}

const weekLabel = (iso: string) => formatShortDate(iso).replace(/, \d{4}$/, '')

function Trends({ r }: { r: TeamResultsDto }) {
  // The period lives in the address (UX-07), so a reload, or Back from an intervention, keeps it.
  const [view, setView] = useUrlChoice<'quarter' | 'week'>('period', 'quarter', ['quarter', 'week'])
  const panelId = useId()
  const quarterly = (key: string) => r.trends[key] ?? []
  const series: Series[] = [
    { key: 'engagement', label: 'Engagement score', note: 'Average of the 12 item averages', points: quarterly('engagement'), decimals: 2, suffix: '' },
    { key: 'Q00', label: measureName('Q00'), note: 'December annual survey only', points: quarterly('Q00'), decimals: 2, suffix: '' },
    ...r.outcomes.map((o) => ({ key: o.id, label: o.name, points: quarterly(o.id), decimals: o.decimals, suffix: unitSuffix(o.unit) })),
    { key: 'response', label: 'Response rate', note: 'A data-quality signal only', points: quarterly('response'), decimals: 0, suffix: '%' },
  ]
  const recent = (points: TrendPoint[]) => points.slice(-WEEKS_SHOWN).map((p) => ({ ...p, label: weekLabel(p.period) }))
  const w = r.weekly
  const weekly: Series[] = w
    ? [
        { key: 'absenteeism', label: 'Absenteeism', points: recent(w.absenteeism), decimals: 1, suffix: '%' },
        { key: 'productivity', label: 'Productivity', points: recent(w.productivity), decimals: 1, suffix: '' },
        { key: 'csat', label: 'Customer satisfaction', points: recent(w.csat), decimals: 1, suffix: '' },
        { key: 'workCompleted', label: 'Work completed', note: 'Contacts or cases handled', points: recent(w.workCompleted), decimals: 0, suffix: '' },
      ]
    : []
  const lastWeek = weekly[0]?.points[weekly[0].points.length - 1]?.period
  const hasWeekly = weekly.some((s) => s.points.some((p) => p.value !== null))
  const showWeekly = view === 'week' && hasWeekly

  return (
    <Disclosure title="Trends" meta="Engagement and outcomes over time" lazy defaultOpen>
      {hasWeekly && (
        <Tabs
          label="Trend period"
          value={view}
          onChange={setView}
          options={[
            { value: 'quarter', label: 'By quarter' },
            { value: 'week', label: 'Weekly operations' },
          ]}
          panelId={panelId}
        />
      )}
      {/* At full width from lg (D193), three or four charts a row. */}
      <div {...tabPanelProps(panelId, view, hasWeekly)} className="mt-5 grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {(showWeekly ? weekly : series).map((s) => (
          <TrendTile key={s.key} s={s} team={r.team.name} period={showWeekly ? 'by week' : 'by quarter'} />
        ))}
      </div>
      <p className="mt-5 text-xs text-muted">
        {showWeekly && lastWeek ? `Last ${WEEKS_SHOWN} weeks, through the week of ${formatShortDate(lastWeek)}. ` : ''}
        Gaps mark periods below the privacy minimum.
      </p>
    </Disclosure>
  )
}

function TrendTile({ s, team, period }: { s: Series; team: string; period: string }) {
  const data = s.points.map((p) => ({ label: p.label, value: p.value }))
  const hasValues = data.some((p) => p.value !== null)
  return (
    <figure className="min-w-0">
      <figcaption className="mb-2 sm:min-h-10.5">
        <span className="block text-base font-bold text-ink">{s.label}</span>
        {s.note && <span className="block text-xs text-muted">{s.note}</span>}
      </figcaption>
      {hasValues ? (
        <TrendChart data={data} decimals={s.decimals} suffix={s.suffix} label={`${team} ${s.label} ${period}`} seriesLabel={team} />
      ) : (
        <p className="py-6 text-sm text-muted">No reportable values in this period.</p>
      )}
    </figure>
  )
}
