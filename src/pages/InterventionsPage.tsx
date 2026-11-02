import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router'
import { Plus } from 'lucide-react'
import { needsAttention } from '../../shared/attention'
import { measureName, VERDICT_LABELS, type InterventionsDto, type InterventionView, type ShownAssessment, type ShownIntervention } from '../types'
import { useApi } from '../lib/api'
import { formatShortDate, plural } from '../lib/format'
import { useTrack } from '../lib/metrics'
import { TEAM_SEARCH_ABOVE, teamMatches } from '../lib/search'
import { useAuth } from '../components/layout/AuthContext'
import { Button, ButtonLink, Card, Container, FilterStatus, PageHeader, SearchField, Select, tabPanelProps, Tabs } from '../components/ui/primitives'
import { EmptyState, Loadable } from '../components/ui/states'
import { ConfidenceMeter, TierBadge, VerdictBadge } from '../components/ui/verdict'

/** The same views the success metrics accept (shared/metrics.ts), so the two cannot drift. */
type View = InterventionView

const VIEWS: { value: View; label: string; empty: { title: string; text: string } }[] = [
  { value: 'all', label: 'All', empty: { title: 'No interventions match these filters', text: 'Pick another intervention type.' } },
  { value: 'verdicts', label: 'With a verdict', empty: { title: 'No verdicts yet', text: 'None of these interventions has a verdict yet.' } },
  { value: 'waiting', label: 'No verdict yet', empty: { title: 'Nothing waiting for a verdict', text: 'Each of these interventions has a verdict, has stopped, or needs attention.' } },
  { value: 'attention', label: 'Needs attention', empty: { title: 'Nothing needs attention', text: 'No check-ins are overdue, none is marked not carried out or completion unknown, and no “Other” entry waits to be categorized.' } },
  { value: 'ended', label: 'Stopped or final', empty: { title: 'Nothing stopped or final', text: 'None of these interventions has stopped or reached its final verdict, which arrives with the fourth after quarter.' } },
]

const WAITING: string[] = ['descriptive', 'not-reportable', 'unreliable']

function inView(iv: ShownIntervention, v: View) {
  const a = iv.assessment
  if (v === 'verdicts') return a.state === 'verdict' && !a.paused
  // While reviewers pause verdicts, results show without a label, so they count as waiting.
  if (v === 'waiting') return WAITING.includes(a.state) || (a.state === 'verdict' && !!a.paused)
  // Home's rule, so this tab lists the interventions Home's "Needs attention" names (UX-13).
  if (v === 'attention') return needsAttention(iv)
  if (v === 'ended') return iv.status !== 'Active'
  return true
}

export default function InterventionsPage() {
  const state = useApi<InterventionsDto>('/interventions')
  return (
    <Loadable state={state} label="Loading interventions">
      {(d) => <InterventionsView rows={d.interventions} />}
    </Loadable>
  )
}

function InterventionsView({ rows }: { rows: ShownIntervention[] }) {
  const { user, meta } = useAuth()
  const isHrbp = user.role === 'hrbp'
  const [params, setParams] = useSearchParams()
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
  const searchable = new Set(rows.map((iv) => iv.teamId)).size > TEAM_SEARCH_ABOVE
  // The box keeps its own text and copies it to the URL: the router applies URL changes later, so a box
  // bound straight to the URL could drop keystrokes.
  const [team, setTeam] = useState(() => (searchable ? (params.get('team') ?? '') : ''))
  // The box's own edits replace the history entry; a link (such as the main navigation) or Back and Forward can change
  // ?team= while the list stays open, and the box follows those.
  const location = useLocation()
  const navigation = useNavigationType()
  // The box's text reaches the address 300 ms after the last keystroke, so typing writes it once (UX-16).
  const teamWrite = useRef<number | undefined>(undefined)
  useEffect(() => {
    if (navigation === 'REPLACE') return
    // A write still waiting would put the old search back on the new address.
    window.clearTimeout(teamWrite.current)
    setTeam(searchable ? (new URLSearchParams(location.search).get('team') ?? '') : '')
  }, [location.key, location.search, navigation, searchable])
  // Leaving the list drops a write still waiting, which would otherwise land on the next page's address.
  useEffect(() => () => window.clearTimeout(teamWrite.current), [])
  // R-11: how the list is narrowed, once when it opens and on each change; never the typed team, only whether a search is in use.
  // A view counts once it has held for 800 ms, so arrowing through the tabs counts only the one the list settles on (UX-21).
  useTrack({ event: 'interventions_filtered', view: view.value, result, type, searched: team.trim() !== '' }, { settleMs: 800 })
  const setParam = (key: 'view' | 'unit' | 'type' | 'result' | 'team', value: string) => {
    // Build on the live URL: the router's copy can lag a render behind a quick second change.
    const next = new URLSearchParams(window.location.search)
    if (value === 'all' || value === '') next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }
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
    setTeam(v)
    window.clearTimeout(teamWrite.current)
    teamWrite.current = window.setTimeout(() => setParam('team', v.trim()), 300)
  }
  const showAll = () => {
    edited()
    window.clearTimeout(teamWrite.current)
    setTeam('')
    setParams({}, { replace: true })
  }

  // A menu type also takes in the "Other" entries categorized as it, as the playbook groups them (FR-01); entries logged
  // during use are listed too but stay out of the playbook (D27).
  const ofType = (iv: ShownIntervention) => type === 'all' || iv.type === type || iv.playbookCategory === type
  const filtered = rows.filter((iv) => (unit === 'all' || iv.unitName === unit) && ofType(iv) && (result === 'all' || iv.assessment.label === result) && teamMatches(iv.teamName, team))
  const shown = filtered.filter((iv) => inView(iv, view.value))
  const filtering = unit !== 'all' || type !== 'all' || result !== 'all' || team.trim() !== ''
  const emptyText = filtering ? 'Change or clear the filters above, or show every intervention.' : view.empty.text
  // What the status line reads once the reader's changes settle: how many interventions show, or the empty state's title.
  const status = shown.length ? `${plural(shown.length, 'intervention')} shown` : view.empty.title

  return (
    <Container>
      <PageHeader
        eyebrow="Interventions"
        title="Logged interventions"
        description="Every intervention you can see, listed by team, then start date."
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
          text="Interventions your teams log appear here with whether they were carried out and their current result."
          // Secondary, as the header's Log intervention is the screen's one primary action (UX-25).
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
            {/* On phones the filters stack at full width. */}
            <div className="flex w-full flex-wrap gap-4 sm:w-auto">
              {searchable && <SearchField label="Team" value={team} onChange={searchTeam} placeholder="For example, Team C" className="w-full sm:w-52" />}
              {!paused && (
                <Select
                  label="Result"
                  value={result}
                  onChange={(v) => filter('result', v)}
                  options={[{ value: 'all', label: 'All results' }, ...VERDICT_LABELS.map((l) => ({ value: l, label: l }))]}
                  className="w-full sm:w-56"
                />
              )}
              {isHrbp && (
                <Select label="Unit" value={unit} onChange={(v) => filter('unit', v)} options={[{ value: 'all', label: 'All units' }, ...units.map((u) => ({ value: u, label: u }))]} className="w-full sm:w-48" />
              )}
              <Select
                label="Intervention type"
                value={type}
                onChange={(v) => filter('type', v)}
                options={[{ value: 'all', label: 'All types' }, ...types.map((t) => ({ value: t, label: t }))]}
                className="w-full sm:w-56"
              />
            </div>
          </div>
          {/* Outside the panel, so it stays put while the table and the empty state swap. */}
          <FilterStatus text={status} edits={edits} />
          <div {...tabPanelProps(panelId, view.value)}>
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
                <div className="overflow-x-auto">
                  <table className="w-full min-w-240 text-left text-sm">
                    <thead className="border-b border-ink align-bottom text-xs text-ink">
                      <tr>
                        {/* On phones the pinned Team column takes only its names' width and the Intervention column the rest
                            of the screen, so each intervention, and the result under it, stays in view at any phone width
                            (9rem: the page's gutters and the widest Team column, less the cell's right padding, with a few
                            pixels to spare); the other columns take the rest of the table's width. */}
                        <th scope="col" className="sticky left-0 z-10 bg-canvas py-3 pl-0 pr-3 font-semibold max-sm:w-px max-sm:shadow-edge-r">
                          Team
                        </th>
                        <th scope="col" className="px-3 py-3 font-semibold max-sm:w-[calc(100vw-9rem)]">
                          Intervention
                        </th>
                        <th scope="col" className="px-3 py-3 font-semibold">
                          Focus item · intended outcome
                        </th>
                        <th scope="col" className="px-3 py-3 font-semibold">
                          Started
                        </th>
                        <th scope="col" className="px-3 py-3 font-semibold">
                          Carried out?
                        </th>
                        {/* Phones show the result under the intervention's name instead (UX-02). */}
                        <th scope="col" className="px-3 py-3 font-semibold max-sm:hidden">
                          Current result
                        </th>
                        <th scope="col" className="hidden py-3 pl-3 pr-0 font-semibold xl:table-cell">
                          Confidence
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {shown.map((iv) => (
                        <tr key={iv.id} className="align-top">
                          {/* The row's header (A11Y-05). On phones the table scrolls sideways under this pinned Team column. */}
                          <th scope="row" className="sticky left-0 z-10 bg-canvas py-4 pl-0 pr-3 text-left font-normal max-sm:shadow-edge-r">
                            <span className="whitespace-nowrap font-semibold text-ink">{iv.teamName}</span>
                            <div className="whitespace-nowrap text-xs text-muted">{iv.unitName}</div>
                          </th>
                          <td className="px-3 py-4">
                            <Link to={`/interventions/${iv.id}`} className="font-semibold">
                              {iv.typeLabel}
                            </Link>
                            <div className="text-xs text-muted">
                              <span translate="no">{iv.id}</span> · {iv.status}
                            </div>
                            {iv.playbookCategory && (
                              <div className="text-xs text-muted">
                                {iv.loggedDuringUse ? `Categorized as ${iv.playbookCategory}; logged during use, so not in the playbook` : `In the playbook as ${iv.playbookCategory}`}
                              </div>
                            )}
                            {/* Phones show the result here, under the name, instead of in its own column far off-screen (UX-02).
                                Its labels wrap, as on Ask, so it never needs more width than the screen leaves it. */}
                            <div className="mt-2 sm:hidden [&_span]:whitespace-normal">
                              <ResultBlock a={iv.assessment} />
                            </div>
                          </td>
                          <td className="px-3 py-4 text-ink">
                            {measureName(iv.focusItem)}
                            <div className="mt-1.5 text-sm text-ink-soft">{measureName(iv.outcome)}</div>
                          </td>
                          <td className="tabular px-3 py-4 text-ink">
                            <span className="whitespace-nowrap">{formatShortDate(iv.startDate)}</span>
                            {iv.loggedDate !== iv.startDate && <div className="whitespace-nowrap text-xs text-muted">Logged {formatShortDate(iv.loggedDate)}</div>}
                          </td>
                          <td className="px-3 py-4 text-ink">
                            {iv.status === 'Stopped' ? 'Stopped by the team' : iv.assessment.completion}
                            {iv.overdue > 0 && (
                              <div className="text-xs font-semibold text-caution">
                                {plural(iv.overdue, 'check-in')} overdue
                              </div>
                            )}
                          </td>
                          <td className="px-3 py-4 max-sm:hidden">
                            <ResultBlock a={iv.assessment} />
                          </td>
                          <td className="hidden py-4 pl-3 pr-0 xl:table-cell">
                            {iv.assessment.confidence ? <ConfidenceMeter confidence={iv.assessment.confidence} size="sm" /> : <span className="text-xs text-muted">No verdict</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        </>
      )}
    </Container>
  )
}

/**
 * A row's current result: its verdict or state, tier, next step and confidence. The Current result column shows it from
 * 640 px; phones show it under the intervention's name (UX-02).
 */
function ResultBlock({ a }: { a: ShownAssessment }) {
  return (
    <>
      <VerdictBadge a={a} size="sm" />
      <div className="mt-1">
        <TierBadge a={a} />
      </div>
      {/* A verdict's next step, as on Home, so the list shows what to expand or stop without opening each row (F-05). */}
      {a.state === 'verdict' && <div className="mt-1.5 max-w-56 text-xs leading-snug text-ink-soft">Next step: {a.nextStep}</div>}
      {/* Narrower screens fold the confidence column in here, so it always shows with the verdict. */}
      {a.confidence && (
        <div className="mt-1.5 xl:hidden">
          <ConfidenceMeter confidence={a.confidence} size="sm" />
        </div>
      )}
    </>
  )
}
