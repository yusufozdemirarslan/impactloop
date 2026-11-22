import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router'
import { Plus, X } from 'lucide-react'
import { measureName, VERDICT_LABELS, type InterventionsDto, type InterventionView, type ShownAssessment, type ShownIntervention, type TeamBriefDto } from '../types'
import { useApi } from '../lib/api'
import { formatShortDate, plural } from '../lib/format'
import { inView } from '../lib/interventionViews'
import { useTrack } from '../lib/metrics'
import { TEAM_SEARCH_ABOVE, teamMatches } from '../lib/search'
import { useDefaultsLeftOut, useUrlSearch, useWriteParams } from '../lib/urlState'
import { useAuth } from '../components/layout/AuthContext'
import { NotAvailable } from '../components/layout/RoleGate'
import { Button, ButtonLink, Card, Container, cx, FilterStatus, PageHeader, SearchField, Select, tabPanelProps, Tabs, TextLink, TOGGLE_ON, useEdgeFade, useFocusHandoff } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { TeamBrief, TeamMeeting } from '../components/ui/TeamBrief'
import NotFoundPage from './NotFoundPage'
import { ConfidenceMeter, VerdictBadge } from '../components/ui/verdict'
import { listed as matchesFilters } from '../../shared/links'

/** The same views the success metrics accept (shared/metrics.ts), so the two cannot drift. */
type View = InterventionView

const VIEWS: { value: View; label: string; empty: { title: string; text: string } }[] = [
  { value: 'all', label: 'All', empty: { title: 'No interventions match these filters', text: 'Pick another intervention type.' } },
  { value: 'verdicts', label: 'With a verdict', empty: { title: 'No verdicts yet', text: 'None of these interventions has a verdict yet.' } },
  { value: 'waiting', label: 'No verdict yet', empty: { title: 'Nothing waiting for a verdict', text: 'Each of these interventions has a verdict, has stopped, or needs attention.' } },
  { value: 'attention', label: 'Needs attention', empty: { title: 'Nothing needs attention', text: 'No overdue or missing check-ins, nothing marked not carried out, and no “Other” entry to categorize.' } },
  { value: 'ended', label: 'Stopped or final', empty: { title: 'Nothing stopped or final', text: 'None has stopped or reached its final verdict yet.' } },
]

export default function InterventionsPage() {
  // E1: ?team=<id>&view=review is one team's printable review brief, built by the rules on the server; E2's
  // ?team=<id>&view=meeting is the same brief as the review meeting's page.
  const [params] = useSearchParams()
  const view = params.get('view')
  const review = view === 'review' || view === 'meeting' ? params.get('team') : null
  const state = useApi<InterventionsDto>(review ? null : '/interventions', { live: true })
  if (review) return <TeamReview key={`${view}-${review}`} teamId={review} meeting={view === 'meeting'} />
  return (
    <Loadable state={state} skeleton label="Loading interventions">
      {(d) => <InterventionsView rows={d.interventions} />}
    </Loadable>
  )
}

function TeamReview({ teamId, meeting }: { teamId: string; meeting: boolean }) {
  const state = useApi<TeamBriefDto>(`/ask/team-brief/${encodeURIComponent(teamId)}`, { live: true })
  // A team that does not exist, or one outside the scope, gets Page not found or Not available, as Team results does.
  if (state.error?.status === 404) return <NotFoundPage />
  if (state.error?.status === 403) return <NotAvailable reason={state.error.message} />
  return (
    <Loadable state={state} skeleton="crumb" label={meeting ? 'Loading the review meeting' : 'Loading the review brief'}>
      {(d) => (meeting ? <TeamMeeting d={d} /> : <TeamBrief d={d} />)}
    </Loadable>
  )
}

function InterventionsView({ rows }: { rows: ShownIntervention[] }) {
  const { user, meta } = useAuth()
  const isHrbp = user.role === 'hrbp'
  const [params] = useSearchParams()
  const write = useWriteParams()
  const panelId = useId()

  // Filter options come from the list itself: units by name, types in menu order with "Other" last.
  const units = [...new Set(rows.map((iv) => iv.unitName))].sort((x, y) => x.localeCompare(y))
  const menuOrder = new Map(meta.menu.map((m, i) => [m.type, i]))
  const rank = (t: string) => (t === 'Other' ? Number.MAX_SAFE_INTEGER : (menuOrder.get(t) ?? menuOrder.size))
  // A playbook type opens this list filtered to it, even when no team in scope has logged that type yet.
  const asked = params.get('type')
  const listed = asked && meta.menu.some((m) => m.type === asked) ? [asked] : []
  const types = [...new Set([...rows.map((iv) => iv.type), ...listed])].sort((x, y) => rank(x) - rank(y) || x.localeCompare(y))

  const view = VIEWS.find((v) => v.value === params.get('view')) ?? VIEWS[0]
  const unit = (isHrbp && units.find((u) => u === params.get('unit'))) || 'all'
  const type = types.find((t) => t === params.get('type')) ?? 'all'
  // Result and team narrow the list to what is ready to decide on (R-03); teams keep their alphabetical order.
  // While reviewers pause verdicts there are no labels, so there is no result filter either.
  const paused = meta.modes.pauseVerdicts
  const result = (!paused && VERDICT_LABELS.find((l) => l === params.get('result'))) || 'all'
  // Loopy's links (P7): ?teamId=C lists Team C only, never Team CC as the search's "c" would, behind a control that
  // removes it; ?intervention=IL-1042 marks that row and puts focus on its link. Both follow every change of address.
  const exact = meta.teams.find((t) => t.id === params.get('teamId'))
  const marked = rows.find((iv) => iv.id === params.get('intervention'))?.id
  // G6: ?batch= lists one save's entries for several teams (a rollout) and nothing else, behind a control that removes
  // it. Each stays its own entry: no figure, verdict or button covers the save. Only entries in scope are listed.
  const saves = new Map<string, number>()
  for (const iv of rows) if (iv.batchId) saves.set(iv.batchId, (saves.get(iv.batchId) ?? 0) + 1)
  const rollout = rows.find((iv) => iv.batchId && iv.batchId === params.get('batch'))
  // A value the list does not offer, from an old or edited link, reads as all and leaves the address, as all does (B24).
  useDefaultsLeftOut({ view: view.value === 'all', unit: unit === 'all', type: type === 'all', result: result === 'all', teamId: !exact, intervention: !marked, batch: !rollout })
  const searchable = new Set(rows.map((iv) => iv.teamId)).size > TEAM_SEARCH_ABOVE
  // The box keeps its own text, which reaches ?team= once typing pauses (UX-16), or as the box loses focus, so a search
  // typed just before following a link is there on Back (UX-07); a link, Back or Forward that changes ?team= while the
  // list stays open puts its search in the box (src/lib/urlState.ts).
  const search = useUrlSearch('team', searchable)
  const team = search.text
  // R-11: how the list is narrowed, once when it opens and on each change; never the typed team, only whether a search is in use.
  // A view counts once it has held for 800 ms, so arrowing through the tabs counts only the one the list settles on (UX-21).
  // The exact team filter counts as a team search: a boolean, never the team (D47).
  useTrack({ event: 'interventions_filtered', view: view.value, result, type, searched: team.trim() !== '' || !!exact }, { settleMs: 800 })
  // Each change replaces the history entry and leaves "all" out of the address (UX-07).
  const setParam = (key: 'view' | 'unit' | 'type' | 'result', value: string) => write({ [key]: value === 'all' ? null : value })
  // The reader's own changes to the filters and the search, which the status line under them reads out (A11Y-06). The
  // view tabs announce themselves.
  const [edits, setEdits] = useState(0)
  const edited = () => setEdits((n) => n + 1)
  const filter = (key: 'unit' | 'type' | 'result', value: string) => {
    edited()
    setParam(key, value)
  }
  const searchTeam = (v: string) => {
    edited()
    search.type(v)
  }
  const showAll = () => {
    edited()
    search.clear()
    write({ view: null, unit: null, type: null, result: null, team: null, teamId: null, batch: null })
  }
  const showEveryTeam = () => {
    edited()
    write({ teamId: null })
  }
  const showEverySave = () => {
    edited()
    write({ batch: null })
  }

  // The shared rule Loopy counts with (P3): a menu type also takes in the "Other" entries categorized as it, as the
  // playbook groups them (FR-01); entries logged during use are listed too but stay out of the playbook (D27).
  const filters = { unit: unit === 'all' ? undefined : unit, type: type === 'all' ? undefined : type, result: result === 'all' ? undefined : result, teamId: exact?.id }
  const filtered = rows.filter((iv) => matchesFilters(iv, filters) && teamMatches(iv.teamName, team) && (!rollout || iv.batchId === rollout.batchId))
  const shown = filtered.filter((iv) => inView(iv, view.value))
  const filtering = unit !== 'all' || type !== 'all' || result !== 'all' || team.trim() !== '' || !!exact || !!rollout
  const list = useRef<HTMLTableSectionElement>(null)
  const saveToggle = useRef<HTMLButtonElement>(null)
  const { key } = useLocation()
  const navigation = useNavigationType()
  useEffect(() => {
    // Only on arrival by a link, Back or Forward: the page's own changes of filters keep focus where the reader is. A
    // save's link leaves with the rest of the list, so its control takes focus.
    const link = navigation === 'REPLACE' ? null : (list.current?.querySelector<HTMLElement>('tr[data-highlight] a') ?? saveToggle.current)
    if (!link) return
    link.focus({ preventScroll: true })
    link.scrollIntoView({ block: 'center' })
  }, [marked, key])
  const emptyText = filtering ? 'Change or clear the filters above.' : view.empty.text
  // What the status line reads once the reader's changes settle: how many interventions show, or the empty state's title.
  const status = shown.length ? `${plural(shown.length, 'intervention')} shown` : view.empty.title
  // Show all interventions leaves with the empty state it sits in: focus goes to the first intervention now listed in its
  // place (A11Y-01).
  const results = useRef<HTMLDivElement>(null)
  useFocusHandoff(shown.length === 0, { onClose: () => results.current?.querySelector<HTMLElement>('tbody a') })
  // The scope or the Unit filter names a lone unit, so the rows leave it out (D193).
  const oneUnit = unit !== 'all' || units.length < 2

  return (
    <Container>
      <PageHeader
        eyebrow="Interventions"
        title="Logged interventions"
        actions={
          user.screens.includes('menu') ? (
            <ButtonLink to="/menu" variant="secondary">
              Manage menu
            </ButtonLink>
          ) : undefined
        }
      />
      {rows.length === 0 ? (
        <EmptyState
          title="No interventions logged yet"
          text="Interventions your teams log appear here."
          // Secondary, beside the header's Log intervention, which is solid teal on every screen (UX-25, D166).
          action={
            user.screens.includes('log') ? (
              <ButtonLink to="/log" variant="secondary" size="sm">
                <Plus className="h-4 w-4" aria-hidden /> Log intervention
              </ButtonLink>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-6">
            {/* The rule under the tabs runs on to the filters, or across the row when the filters wrap below it. Arrow keys
                choose a view as a click does, replacing the URL, so stepping through views adds no history entries. */}
            <div className="min-w-0 flex-auto">
              <Tabs
                label="Result filter"
                value={view.value}
                onChange={(v) => setParam('view', v)}
                options={VIEWS.map((v) => ({ value: v.value, label: v.label, count: filtered.filter((iv) => inView(iv, v.value)).length }))}
                panelId={panelId}
              />
            </div>
            {/* On phones the filters stack at full width, since two side by side clip a chosen value or the team hint (D193);
                from 640 px to lg they fill two columns, so four make two rows of two. */}
            <div className="grid w-full grid-cols-1 items-end gap-4 sm:grid-cols-2 lg:flex lg:w-auto lg:flex-wrap">
              {/* The exact team filter shows as a chosen toggle, so the narrowed list always says why; pressing it lists every team again. */}
              {exact && (
                <button type="button" aria-pressed onClick={showEveryTeam} className={cx('inline-flex h-11 w-full items-center justify-between gap-2 self-end rounded-sm border px-3 text-sm font-semibold transition-colors sm:h-10 lg:w-auto', TOGGLE_ON)}>
                  {exact.name} only
                  <X className="h-4 w-4 shrink-0" aria-hidden />
                </button>
              )}
              {rollout && (
                <button ref={saveToggle} type="button" aria-pressed onClick={showEverySave} className={cx('inline-flex min-h-11 w-full items-center justify-between gap-2 self-end rounded-sm border px-3 py-1.5 text-left text-sm font-semibold transition-colors sm:min-h-10 lg:w-auto', TOGGLE_ON)}>
                  <span className="min-w-0 wrap-anywhere">
                    {rollout.typeLabel}, logged together {formatShortDate(rollout.loggedDate)}
                  </span>
                  <X className="h-4 w-4 shrink-0" aria-hidden />
                </button>
              )}
              {searchable &&<SearchField label="Team" value={team} onChange={searchTeam} onBlur={search.flush} placeholder="For example, Mortgage Servicing" className="w-full lg:w-56" />}
              {!paused && (
                <Select
                  label="Result"
                  value={result}
                  onChange={(v) => filter('result', v)}
                  options={[{ value: 'all', label: 'All results' }, ...VERDICT_LABELS.map((l) => ({ value: l, label: l }))]}
                  className="w-full lg:w-56"
                  inAddress
                />
              )}
              {isHrbp && (
                <Select label="Unit" value={unit} onChange={(v) => filter('unit', v)} options={[{ value: 'all', label: 'All units' }, ...units.map((u) => ({ value: u, label: u }))]} className="w-full lg:w-56" inAddress />
              )}
              <Select
                label="Intervention type"
                value={type}
                onChange={(v) => filter('type', v)}
                options={[{ value: 'all', label: 'All types' }, ...types.map((t) => ({ value: t, label: t }))]}
                className="w-full lg:w-56"
                inAddress
              />
            </div>
          </div>
          {/* Outside the panel, so it stays put while the table and the empty state swap. */}
          <FilterStatus text={status} edits={edits} />
          <div ref={results} {...tabPanelProps(panelId, view.value)}>
            {shown.length === 0 ? (
              <EmptyState
                className="mt-6"
                title={view.empty.title}
                text={emptyText}
                action={
                  <Button variant="secondary" size="sm" onClick={showAll}>
                    Show all interventions
                  </Button>
                }
              />
            ) : (
              // An open table under the header rule, as on Gallup News: no frame, only rules between rows.
              <Card className="mt-6 border-0">
                <TableBox>
                  <table className="w-full min-w-240 text-left text-sm sm:max-lg:min-w-0">
                    <caption className="sr-only">Logged interventions</caption>
                    <thead className="border-b border-ink align-bottom text-xs text-ink">
                      <tr>
                        {/* On phones the pinned Team column takes only its names' width and the Intervention column the rest
                            of the screen, so each intervention, and the result under it, stays in view at any phone width
                            (9rem: the page's gutters and the widest Team column, less the cell's right padding, with a few
                            pixels to spare); the other columns take the rest of the table's width. The Team column keeps
                            at least 6rem, the width the 9rem allows it, even where a one-unit list drops the unit line, so
                            no sliver of the Focus column shows at the screen's edge (D193). From 640 px to lg
                            the table drops its minimum width and fits the screen, with each result under its intervention:
                            the Intervention column prefers 256 px, room for its result block, and the Focus column takes at
                            least 128 px, low enough that the columns' minimums still fit at 640 px. */}
                        <th scope="col" className="sticky left-0 z-10 bg-canvas py-3 pl-0 pr-3 font-semibold max-sm:w-px max-sm:min-w-24 max-sm:shadow-edge-r">
                          Team
                        </th>
                        <th scope="col" className="px-3 py-3 font-semibold max-sm:w-[calc(100vw-9rem)] sm:max-lg:w-64">
                          Intervention
                        </th>
                        <th scope="col" className="px-3 py-3 font-semibold sm:max-lg:min-w-32">
                          Focus item · intended outcome
                        </th>
                        <th scope="col" className="px-3 py-3 font-semibold">
                          Started
                        </th>
                        {/* 96 px below lg, so a filtered list with no long label never squeezes "Carried out" onto two lines. */}
                        <th scope="col" className="px-3 py-3 font-semibold sm:max-lg:min-w-24">
                          Carried out?
                        </th>
                        {/* Below lg (phones and tablets) the result sits under the intervention's name instead (UX-02). */}
                        <th scope="col" className="px-3 py-3 font-semibold max-lg:hidden">
                          Current result · next step
                        </th>
                        <th scope="col" className="hidden py-3 pl-3 pr-0 font-semibold xl:table-cell">
                          Confidence
                        </th>
                      </tr>
                    </thead>
                    <tbody ref={list} className="divide-y divide-line">
                      {shown.map((iv) => (
                        // A marked row (P7) takes the row marks of Check-ins and Menu (D39): the brand bar and the tint.
                        <tr key={iv.id} data-highlight={iv.id === marked || undefined} aria-current={iv.id === marked || undefined} className={cx('align-top', iv.id === marked && 'bg-brand-tint')}>
                          {/* The row's header (A11Y-05). On phones the table scrolls sideways under this pinned Team column. */}
                          <th scope="row" className={cx('sticky left-0 z-10 py-4 pr-3 text-left font-normal max-sm:shadow-edge-r', iv.id === marked ? 'border-l-3 border-l-brand bg-brand-tint pl-3' : 'bg-canvas pl-0')}>
                            {/* A long team name wraps on phones and tablets, so the pinned column leaves the intervention its room (D201). */}
                            <span className="font-semibold text-ink lg:whitespace-nowrap">{iv.teamName}</span>
                            {!oneUnit && <div className="whitespace-nowrap text-xs text-muted">{iv.unitName}</div>}
                          </th>
                          <td className="text-pretty px-3 py-4">
                            <Link to={`/interventions/${iv.id}`} className="font-semibold">
                              {iv.typeLabel}
                            </Link>
                            <div className="text-xs text-muted">
                              <span translate="no">{iv.id}</span> · {iv.status}
                            </div>
                            {/* G6: the other entries of the save that logged it, in scope, listed together. */}
                            {!rollout && iv.batchId && (saves.get(iv.batchId) ?? 0) > 1 && (
                              <TextLink to={`/interventions?batch=${iv.batchId}`} className="mt-1">
                                Logged together with {plural(saves.get(iv.batchId)! - 1, 'other team')}
                              </TextLink>
                            )}
                            {iv.playbookCategory && (
                              <div className="text-xs text-muted">
                                {iv.loggedDuringUse ? `Categorized as ${iv.playbookCategory}; logged during use, so not in the playbook` : `In the playbook as ${iv.playbookCategory}`}
                              </div>
                            )}
                            {/* Below lg the result shows here, under the name, instead of in its own column off-screen (UX-02).
                                Its labels wrap, as on Ask, so it never needs more width than the screen leaves it. */}
                            <div className="mt-2 lg:hidden [&_span]:whitespace-normal">
                              <ResultBlock a={iv.assessment} />
                            </div>
                          </td>
                          <td className="text-pretty px-3 py-4 text-ink">
                            {measureName(iv.focusItem)}
                            <div className="mt-0.5 text-sm text-ink-soft">{measureName(iv.outcome)}</div>
                          </td>
                          <td className="tabular px-3 py-4 text-ink">
                            <span className="whitespace-nowrap">{formatShortDate(iv.startDate)}</span>
                          </td>
                          {/* The overdue line wraps below xl, so this column's minimum stays narrow and the table fits from 640 px;
                              from xl there is room, so the labels keep one line instead of leaving a lone word. */}
                          <td className="text-pretty px-3 py-4 text-ink xl:whitespace-nowrap">
                            {completionLabel(iv.status === 'Stopped' ? 'Stopped by the team' : iv.assessment.completion)}
                            {/* One tap to record them: Check-ins opens at this intervention, marked and focused, as from Home (D193). */}
                            {iv.overdue > 0 &&
                              (user.screens.includes('checkins') ? (
                                <div className="mt-0.5">
                                  <TextLink to={`/check-ins?intervention=${iv.id}`}>{plural(iv.overdue, 'check-in')} overdue</TextLink>
                                </div>
                              ) : (
                                <div className="text-xs font-semibold text-caution">{plural(iv.overdue, 'check-in')} overdue</div>
                              ))}
                          </td>
                          <td className="px-3 py-4 max-lg:hidden">
                            <ResultBlock a={iv.assessment} />
                          </td>
                          <td className="hidden py-4 pl-3 pr-0 xl:table-cell">
                            {iv.assessment.confidence && <ConfidenceMeter confidence={iv.assessment.confidence} size="sm" />}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </TableBox>
              </Card>
            )}
          </div>
        </>
      )}
    </Container>
  )
}

/** The list's sideways box: on phones its right edge fades while columns wait out of view, as Home's dashboard does,
 *  and a link that takes keyboard focus scrolls clear of the pinned Team column (useEdgeFade; D197, scrollability-affordance-hints).
 *  Mounted with the table, since the hook attaches once. Print runs no script, so the fade is dropped there. */
function TableBox({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  // The Intervention column ends at the screen's edge on phones (D193), so the fade stays inside its 12 px right padding
  // and never reaches the text kept in view.
  const [fade] = useEdgeFade(box, 'end', 12)
  return (
    <div ref={box} style={fade} className="overflow-x-auto print:mask-none!">
      {children}
    </div>
  )
}

/** A completion label for the table: "carried out" never splits ("Partly / carried out", not "Partly carried / out"). */
function completionLabel(label: string) {
  const tail = ' carried out'
  return label.endsWith(tail) ? (
    <>
      {label.slice(0, -tail.length)} <span className="whitespace-nowrap">carried out</span>
    </>
  ) : (
    label
  )
}

/**
 * A row's current result: its verdict or state, next step and confidence; the tier shows on the verdict page (D193). The
 * Current result column shows it from lg (1024 px); below that it sits under the intervention's name (UX-02).
 */
function ResultBlock({ a }: { a: ShownAssessment }) {
  return (
    <>
      <VerdictBadge a={a} size="sm" />
      {/* A verdict's next step, as on Home, so the list shows what to expand or stop without opening each row (F-05). From
          lg the column's header names it, so its prefix is for screen readers only there (D193). */}
      {a.state === 'verdict' && (
        <div className="mt-1.5 max-w-56 text-pretty text-xs leading-snug text-ink-soft">
          <span className="lg:sr-only">Next step: </span>
          {a.nextStep}
        </div>
      )}
      {/* Narrower screens fold the confidence column in here, so it always shows with the verdict. */}
      {a.confidence && (
        <div className="mt-1.5 xl:hidden">
          <ConfidenceMeter confidence={a.confidence} size="sm" />
        </div>
      )}
    </>
  )
}
