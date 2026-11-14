import { Link } from 'react-router'
import { EyeOff } from 'lucide-react'
import { useRef, useState } from 'react'
import { FUNCTIONS, VERDICT_LABELS, type ResultState, type ShownAssessment, type TeamsDto } from '../types'
import { useApi } from '../lib/api'
import { plural } from '../lib/format'
import { TEAM_SEARCH_ABOVE, teamMatches } from '../lib/search'
import { useUrlChoice, useUrlSearch, useWriteParams } from '../lib/urlState'
import { Button, Chip, Container, cx, FilterStatus, PageHeader, SearchField, Select, useFocusHandoff } from '../components/ui/primitives'
import { useAuth } from '../components/layout/AuthContext'
import { EmptyState, Loadable } from '../components/ui/states'
import { VerdictBadge } from '../components/ui/verdict'

type TeamRowData = TeamsDto['teams'][number]

/** Team results (FR-15) entry point: one table row per team, alphabetical, never ranked or compared. */
export default function TeamsPage() {
  const state = useApi<TeamsDto>('/teams', { live: true })
  return (
    <Loadable state={state} skeleton label="Loading teams">
      {(d) => <TeamsView d={d} />}
    </Loadable>
  )
}

function TeamsView({ d }: { d: TeamsDto }) {
  const { user } = useAuth()
  // Units by name, as on Interventions: the teams come in name order, which reaches Team AA (Carrow) before Team N
  // (Bellmont) (teams-3).
  const units = [...new Map(d.teams.map((t) => [t.team.unitId, t.team.unitName])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const unitFilter = user.role === 'hrbp' && units.length > 1
  const searchable = d.teams.length > TEAM_SEARCH_ABOVE
  // The unit, the function and the team search live in the address, as on Interventions (UX-07), so Back from a team, a
  // reload and a shared link keep them. A unit or function this list does not hold reads as all, and leaves the address
  // (B24).
  const [unit, setUnit] = useUrlChoice<string>('unit', 'all', unitFilter ? ['all', ...units.map(([id]) => id)] : ['all'])
  const [fn, setFn] = useUrlChoice<string>('fn', 'all', ['all', ...FUNCTIONS])
  const search = useUrlSearch('team', searchable)
  const write = useWriteParams()
  // The reader's own changes to the filters and the search, which the status line reads out (A11Y-06).
  const [edits, setEdits] = useState(0)
  const narrow = (set: (v: string) => void) => (v: string) => {
    set(v)
    setEdits((n) => n + 1)
  }
  const shown = d.teams.filter((t) => (unit === 'all' || t.team.unitId === unit) && (fn === 'all' || t.team.function === fn) && teamMatches(t.team.name, search.text))
  // Show all teams leaves with the empty state it sits in: focus goes to the first team now listed in its place (A11Y-01).
  const list = useRef<HTMLDivElement>(null)
  useFocusHandoff(d.teams.length > 0 && shown.length === 0, { onClose: () => list.current?.querySelector<HTMLElement>('a') })
  return (
    <Container>
      {/* In the table's column, so the filters sit over the list they narrow, not over blank page (D193). */}
      <div className="max-w-3xl">
        <PageHeader
          eyebrow="Team results"
          title="Teams at a glance"
          description={`${d.latestQuarter} results, listed alphabetically and never ranked.`}
          actions={
            d.teams.length > 0 && (
              // On phones the filters stack at full width.
              <div className="flex w-full flex-wrap gap-4 sm:w-auto">
                {searchable && <SearchField label="Team" value={search.text} onChange={narrow(search.type)} onBlur={search.flush} placeholder="For example, Team C" className="w-full sm:w-56" />}
                {unitFilter && (
                  <Select label="Unit" value={unit} onChange={narrow(setUnit)} options={[{ value: 'all', label: 'All units' }, ...units.map(([id, name]) => ({ value: id, label: name }))]} className="w-full sm:w-56" inAddress />
                )}
                <Select label="Function" value={fn} onChange={narrow(setFn)} options={[{ value: 'all', label: 'All functions' }, ...FUNCTIONS.map((f) => ({ value: f, label: f }))]} className="w-full sm:w-56" inAddress />
              </div>
            )
          }
        />
      </div>
      {/* Outside the switch below, so it stays put while the table and the empty state swap. */}
      <FilterStatus text={shown.length ? `${plural(shown.length, 'team')} shown` : 'No teams match these filters'} edits={edits} />
      {d.teams.length === 0 ? (
        <EmptyState title="No teams in your scope" text="Your account has no teams assigned yet. Ask an administrator to assign your teams." />
      ) : shown.length === 0 ? (
        <EmptyState
          title="No teams match these filters"
          text={`Try another ${unitFilter ? 'unit or ' : ''}function${searchable ? ', or clear the search' : ''}.`}
          action={
            <Button
              variant="secondary"
              onClick={() => {
                search.clear()
                write({ unit: null, fn: null, team: null })
                setEdits((n) => n + 1)
              }}
            >
              Show all teams
            </Button>
          }
        />
      ) : (
        // One ruled table, not a card per team (D193): each label once in its header. It fits a 320 px phone, as the
        // results' chips wrap, so it never scrolls sideways.
        <div ref={list} className="max-w-3xl">
          <table aria-label="Teams" className="w-full text-left text-sm">
            <thead className="border-b border-ink align-bottom text-xs text-ink">
              <tr>
                <th scope="col" className="py-3 pr-3 font-semibold">
                  Team
                </th>
                <th scope="col" className="px-3 py-3 text-right font-semibold">
                  Engagement score
                </th>
                <th scope="col" className="py-3 pl-3 font-semibold">
                  Latest result
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {shown.map((t) => (
                <TeamRow key={t.team.id} t={t} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Container>
  )
}

function TeamRow({ t }: { t: TeamRowData }) {
  const { team } = t
  return (
    <tr className="align-top">
      <th scope="row" className="py-3 pr-3 text-left font-normal">
        <Link to={`/teams/${team.id}`} className="inline-flex min-h-6 items-center font-semibold">
          {team.name}
        </Link>
        <span className="block text-xs text-muted">{team.function}</span>
        {/* Below the privacy minimum: no figures, not even headcount or interventions; marked as on Home (D193). */}
        {team.suppressed && (
          <span className="mt-0.5 flex items-center gap-1 text-xs text-muted">
            <EyeOff className="h-3 w-3 shrink-0" aria-hidden /> Below the privacy minimum
          </span>
        )}
      </th>
      {team.suppressed ? (
        <td colSpan={2} />
      ) : (
        <>
          <td className="tabular px-3 py-3 text-right font-semibold leading-6 text-ink">{t.engagement === null ? <span className="text-xs font-normal text-muted">Not reportable</span> : t.engagement.toFixed(2)}</td>
          <td className="py-3 pl-3 [&_span]:whitespace-normal">
            {t.latest && <LatestBadge label={t.latest} />}
            <span className={cx('block text-xs text-muted', t.latest ? 'mt-1' : 'leading-6')}>{t.interventions === 0 ? 'No interventions logged' : plural(t.interventions, 'intervention')}</span>
          </td>
        </>
      )}
    </tr>
  )
}

/** /api/teams sends the latest result as its label only; map it back to the state VerdictBadge styles. */
const STATE_BY_LABEL: Record<string, ResultState> = {
  'Below the evidence minimum': 'descriptive',
  'Not reportable': 'not-reportable',
  'Descriptive only: dates unreliable': 'unreliable',
  'Not carried out': 'not-carried-out',
  'Completion unknown': 'completion-unknown',
  Stopped: 'stopped',
  'Verdicts paused by reviewers': 'verdict',
}

function LatestBadge({ label }: { label: string }) {
  const verdict = VERDICT_LABELS.find((l) => l === label)
  const state = verdict ? 'verdict' : STATE_BY_LABEL[label]
  if (!state) return <Chip tone="outline">{label}</Chip>
  const a: Pick<ShownAssessment, 'state' | 'label' | 'stateLabel'> = { state, label: verdict, stateLabel: label }
  return <VerdictBadge a={a as ShownAssessment} size="sm" />
}
