import { Link } from 'react-router'
import { EyeOff } from 'lucide-react'
import { useRef, useState } from 'react'
import { FUNCTIONS, VERDICT_LABELS, type ResultState, type ShownAssessment, type TeamsDto } from '../types'
import { useApi } from '../lib/api'
import { plural } from '../lib/format'
import { TEAM_SEARCH_ABOVE, teamMatches } from '../lib/search'
import { useUrlChoice, useUrlSearch, useWriteParams } from '../lib/urlState'
import { Button, Chip, Container, Eyebrow, FilterStatus, PageHeader, SearchField, Select, useFocusHandoff } from '../components/ui/primitives'
import { useAuth } from '../components/layout/AuthContext'
import { EmptyState, Loadable } from '../components/ui/states'
import { VerdictBadge } from '../components/ui/verdict'

type TeamCardData = TeamsDto['teams'][number]

/** Team results (FR-15) entry point: one card per team, alphabetical, never ranked or compared. */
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
  const grid = useRef<HTMLDivElement>(null)
  useFocusHandoff(d.teams.length > 0 && shown.length === 0, { onClose: () => grid.current?.querySelector<HTMLElement>('a') })
  return (
    <Container>
      <PageHeader
        eyebrow="Team results"
        title="Teams at a glance"
        description={`Latest results for ${d.latestQuarter}, listed alphabetically and never ranked. Open a team for its items, trends and verdicts.`}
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
      {/* Outside the switch below, so it stays put while the grid and the empty state swap. */}
      <FilterStatus text={shown.length ? `${plural(shown.length, 'team')} shown` : 'No teams match these filters'} edits={edits} />
      {d.teams.length === 0 ? (
        <EmptyState title="No teams in your scope" text="Your account has no teams assigned yet. Ask an administrator to assign your teams." />
      ) : shown.length === 0 ? (
        <EmptyState
          title="No teams match these filters"
          text="Choose another unit or function, or clear the team search, to see its teams."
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
        <div ref={grid} className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((t) => (
            <TeamCard key={t.team.id} t={t} />
          ))}
        </div>
      )}
    </Container>
  )
}

function TeamCard({ t }: { t: TeamCardData }) {
  const { team } = t
  return (
    <Link
      to={`/teams/${team.id}`}
      className="group flex flex-col border border-line bg-canvas p-4 text-ink sm:p-5 no-underline transition-colors hover:border-ink-soft hover:no-underline active:border-ink-soft active:bg-surface"
    >
      <Eyebrow>{team.function}</Eyebrow>
      <div className="mt-1">
        <h2 className="font-serif text-xl leading-tight">{team.name}</h2>
      </div>
      {team.suppressed ? (
        // Below the privacy minimum: no numbers of any kind, including headcount. Open on the card, like the other cards'
        // rows, not a box in a box.
        <div className="mt-4 flex items-start gap-3">
          <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden />
          <div>
            <p className="text-balance text-sm font-semibold text-ink">Not reportable: below the privacy minimum</p>
            <p className="mt-1 text-xs leading-snug text-ink-soft">Fewer than 4 members, so no results are shown or used in any total.</p>
          </div>
        </div>
      ) : (
        <>
          {team.members !== null && <p className="text-sm text-muted">{team.members} members</p>}
          <dl className="mt-4 grid grid-cols-2 grid-rows-[auto_auto] gap-x-4">
            <Figure label="Engagement score" value={t.engagement === null ? null : t.engagement.toFixed(2)} />
            <Figure label="Response rate" value={t.responseRate === null ? null : `${Math.round(t.responseRate)}%`} />
          </dl>
          <div className="mt-auto pt-4">
            <div>
              <p className="text-xs text-muted">{t.interventions === 0 ? 'No interventions logged' : t.interventions === 1 ? '1 intervention' : `${t.interventions} interventions · latest`}</p>
              {t.latest && (
                <div className="mt-1">
                  <LatestBadge label={t.latest} />
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </Link>
  )
}

function Figure({ label, value }: { label: string; value: string | null }) {
  // The two labels share a row and the two values the next (a subgrid), so the values line up when a label wraps, and a
  // value that takes two lines ("Not reportable this quarter") never pushes its neighbor down.
  return (
    <div className="row-span-2 grid grid-rows-subgrid">
      <dt className="self-end text-xs font-semibold text-muted">{label}</dt>
      <dd className="tabular self-start pt-1">
        {value === null ? <span className="block text-sm leading-snug text-ink-soft">Not reportable this quarter</span> : <span className="font-serif text-2xl font-semibold leading-none">{value}</span>}
      </dd>
    </div>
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
